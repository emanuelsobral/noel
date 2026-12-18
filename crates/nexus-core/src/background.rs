//! Only automatic jobs enter this scope. Pause between units of work, never inside a transaction.
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

#[derive(Clone)]
pub(crate) struct Activity(watch::Sender<bool>);

impl Default for Activity {
    fn default() -> Self {
        Self(watch::channel(false).0)
    }
}

tokio::task_local! { static AUTOMATIC: Activity; }

impl Activity {
    pub fn playing(&self, value: bool) {
        self.0.send_replace(value);
    }

    pub async fn automatic<F: Future>(&self, job: F) -> F::Output {
        AUTOMATIC.scope(self.clone(), job).await
    }
}

// Tokio tasks do not inherit task locals. Capture the parent before spawning.
pub fn inherit<F: Future>(job: F) -> impl Future<Output = F::Output> {
    let activity = AUTOMATIC.try_with(Clone::clone).ok();
    async move {
        match activity {
            Some(a) => a.automatic(job).await,
            None => job.await,
        }
    }
}

pub fn concurrency(normal: usize) -> usize {
    AUTOMATIC.try_with(|_| normal.min(2)).unwrap_or(normal)
}

pub async fn checkpoint() {
    if let Ok(mut rx) = AUTOMATIC.try_with(|a| a.0.subscribe()) {
        let _ = rx.wait_for(|playing| !*playing).await;
    }
}

pub async fn proceed(token: &CancellationToken) -> bool {
    tokio::select! {
        biased;
        _ = token.cancelled() => false,
        _ = checkpoint() => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::time::{Duration, timeout};

    #[tokio::test]
    async fn game_pauses_automatic_children_only_and_resumes()
    -> Result<(), Box<dyn std::error::Error>> {
        let activity = Activity::default();
        activity.playing(true);
        let mut worker = std::pin::pin!(activity.automatic(async {
            tokio::spawn(inherit(async {
                assert_eq!(concurrency(6), 2);
                checkpoint().await;
            }))
            .await
        }));
        assert!(
            timeout(Duration::from_millis(20), &mut worker)
                .await
                .is_err()
        );
        assert_eq!(concurrency(6), 6);
        timeout(Duration::from_secs(1), checkpoint()).await?;
        activity.playing(false);
        timeout(Duration::from_secs(1), worker).await??;
        Ok(())
    }

    #[tokio::test]
    async fn cancellation_wakes_a_paused_job() {
        let a = Activity::default();
        a.playing(true);
        let token = CancellationToken::new();
        let (ok, ()) = tokio::join!(a.automatic(proceed(&token)), async {
            token.cancel();
        });
        assert!(!ok);
    }
}
