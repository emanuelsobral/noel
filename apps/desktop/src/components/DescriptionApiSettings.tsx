import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Notice } from '../components/Feedback';
import { nexusApi } from '../lib/ipc';

const CREDENTIALS = [
  ['itad_key', 'IsThereAnyDeal · chave de API (descontos e menor preço histórico)'],
  ['rawg_key', 'RAWG · chave de API (opcional)'],
  ['igdb_id', 'IGDB · Client ID da Twitch'],
  ['igdb_secret', 'IGDB · Client Secret da Twitch'],
  ['screenscraper_id', 'ScreenScraper · ID de desenvolvedor (opcional)'],
  ['screenscraper_secret', 'ScreenScraper · senha de desenvolvedor (opcional)'],
  ['deepl_key', 'DeepL API Free · chave de tradução (opcional)'],
];

export function DescriptionApiSettings({ desktop = false }: { desktop?: boolean }) {
  const client = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [sgdbDraft, setSgdbDraft] = useState('');
  const [steamKeyDraft, setSteamKeyDraft] = useState('');
  const [steamIdDraft, setSteamIdDraft] = useState('');
  const [notice, setNotice] = useState('');

  const status = useQuery({
    queryKey: ['description-credentials'],
    queryFn: nexusApi.descriptionCredentialsStatus,
  });
  const sgdbStatus = useQuery({
    queryKey: ['steamgriddb-status'],
    queryFn: nexusApi.getSteamGridDbStatus,
  });
  const steamStatus = useQuery({
    queryKey: ['steam-web-api-status'],
    queryFn: nexusApi.getSteamWebApiStatus,
  });

  const credential = useMutation({
    mutationFn: ({ name, value }: { name: string; value: string }) =>
      nexusApi.setDescriptionCredential(name, value),
    onSuccess: (_, input) => {
      setValues((old) => ({ ...old, [input.name]: '' }));
      setNotice('Configuração salva no cofre do Windows.');
      void client.invalidateQueries({ queryKey: ['description-credentials'] });
    },
  });

  const saveSgdb = useMutation({
    mutationFn: (apiKey: string) => nexusApi.setSteamGridDbApiKey(apiKey),
    onSuccess: () => {
      setSgdbDraft('');
      setNotice('Chave SteamGridDB salva no cofre do Windows.');
      void client.invalidateQueries({ queryKey: ['steamgriddb-status'] });
    },
  });

  const removeSgdb = useMutation({
    mutationFn: () => nexusApi.deleteSteamGridDbApiKey(),
    onSuccess: () => {
      setNotice('Chave SteamGridDB removida do cofre.');
      void client.invalidateQueries({ queryKey: ['steamgriddb-status'] });
    },
  });

  const saveSteam = useMutation({
    mutationFn: ({ apiKey, steamId }: { apiKey: string; steamId: string }) =>
      nexusApi.configureSteamWebApi(apiKey || null, steamId || null),
    onSuccess: () => {
      setSteamKeyDraft('');
      setNotice('Credenciais Steam Web API salvas no cofre do Windows.');
      void client.invalidateQueries({ queryKey: ['steam-web-api-status'] });
    },
  });

  const removeSteam = useMutation({
    mutationFn: () => nexusApi.deleteSteamWebApiKey(),
    onSuccess: () => {
      setSteamKeyDraft('');
      setSteamIdDraft('');
      setNotice('Credenciais Steam Web API removidas do cofre.');
      void client.invalidateQueries({ queryKey: ['steam-web-api-status'] });
    },
  });

  const classify = useMutation({
    mutationFn: nexusApi.classifySteamSoftware,
    onSuccess: (count) => {
      setNotice(`${count} softwares separados dos jogos. Histórico preservado.`);
      void client.invalidateQueries();
    },
  });

  const error =
    classify.error ||
    status.error ||
    credential.error ||
    sgdbStatus.error ||
    saveSgdb.error ||
    removeSgdb.error ||
    steamStatus.error ||
    saveSteam.error ||
    removeSteam.error;

  const currentSteamId = steamIdDraft || steamStatus.data?.steam_id || '';

  const steamOrganization = (
    <div className="mt-6 border-t border-subtle-border pt-5">
      <h3 className="font-semibold">Organização da Steam</h3>
      <p className="my-2 text-sm text-ink-secondary">
        Usa a chave Steam já configurada para separar softwares da biblioteca de jogos e das
        estatísticas. Também executado na sincronização Steam.
      </p>
      <button
        type="button"
        className="console-button"
        disabled={classify.isPending}
        onClick={() => classify.mutate()}
      >
        {classify.isPending ? 'Classificando…' : 'Separar softwares da Steam'}
      </button>
    </div>
  );
  return (
    <section className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2">
      <h2 className="mb-3 text-xl font-bold">APIs e credenciais de provedores</h2>
      <p className="mb-4 text-ink-secondary">
        Todas as chaves de API ficam armazenadas no cofre de credenciais do Windows (keyring).
        Configure apenas os provedores que quiser usar.
      </p>
      {error && (
        <Notice tone="error" className="mb-4">
          {String(error)}
        </Notice>
      )}
      {notice && <Notice className="mb-4">{notice}</Notice>}

      <div
        className={
          desktop ? 'grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : 'max-w-3xl space-y-6'
        }
      >
        <div className="rounded-xl border border-subtle-border bg-canvas/50 p-4 space-y-4">
          <h3 className="text-base font-bold text-ink-primary">
            Artes e Biblioteca (SteamGridDB &amp; Steam)
          </h3>
          <div>
            <label className="block text-sm font-medium">
              SteamGridDB · chave de API (capas, banners e logos)
              <input
                type="password"
                autoComplete="off"
                className="my-2 w-full rounded-lg border border-subtle-border bg-elevated p-3 text-ink-primary"
                aria-label="SteamGridDB · chave de API"
                placeholder={
                  sgdbStatus.data?.configured
                    ? 'Configurada — digite para substituir'
                    : 'Não configurada'
                }
                value={sgdbDraft}
                onChange={(event) => setSgdbDraft(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="console-button"
                disabled={!sgdbDraft.trim() || saveSgdb.isPending}
                onClick={() => saveSgdb.mutate(sgdbDraft.trim())}
              >
                Salvar SteamGridDB
              </button>
              {sgdbStatus.data?.configured && (
                <button
                  type="button"
                  className="console-button"
                  disabled={removeSgdb.isPending}
                  onClick={() => removeSgdb.mutate()}
                >
                  Remover SteamGridDB
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-subtle-border pt-4">
            <label className="block text-sm font-medium">
              Steam Web API · chave de API (biblioteca completa e conquistas)
              <input
                type="password"
                autoComplete="off"
                className="my-2 w-full rounded-lg border border-subtle-border bg-elevated p-3 text-ink-primary"
                aria-label="Steam Web API · chave de API"
                placeholder={
                  steamStatus.data?.configured
                    ? 'Configurada — digite para substituir'
                    : 'Não configurada'
                }
                value={steamKeyDraft}
                onChange={(event) => setSteamKeyDraft(event.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              SteamID64 (17 dígitos)
              <input
                type="text"
                autoComplete="off"
                className="my-2 w-full rounded-lg border border-subtle-border bg-elevated p-3 text-ink-primary"
                aria-label="SteamID64"
                placeholder="Ex.: 76561198000000000"
                value={currentSteamId}
                onChange={(event) => setSteamIdDraft(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="console-button"
                disabled={!steamKeyDraft.trim() || !currentSteamId.trim() || saveSteam.isPending}
                onClick={() =>
                  saveSteam.mutate({
                    apiKey: steamKeyDraft.trim(),
                    steamId: currentSteamId.trim(),
                  })
                }
              >
                Salvar Steam Web API
              </button>
              {steamStatus.data?.configured && (
                <button
                  type="button"
                  className="console-button"
                  disabled={removeSteam.isPending}
                  onClick={() => removeSteam.mutate()}
                >
                  Remover Steam Web API
                </button>
              )}
            </div>
          </div>
          {desktop && steamOrganization}
        </div>

        <div
          className={
            desktop
              ? 'min-w-0 space-y-4 rounded-xl border border-subtle-border bg-canvas/50 p-4'
              : 'space-y-4'
          }
        >
          <h3 className="text-base font-bold text-ink-primary">
            Descrições, imagens, notas e tradução
          </h3>
          <p className="text-sm text-ink-secondary">
            Wikipedia não exige chave. ScreenScraper exige credenciais de desenvolvedor aprovadas
            para o aplicativo. IGDB usa um aplicativo registrado na Twitch. Informe somente
            credenciais de API, nunca a senha pessoal de sua conta.
          </p>
          <p className="text-sm text-ink-secondary">
            RAWG fornece imagens e notas Metacritic quando disponíveis. Tradução via DeepL API Free
            é opcional e acionada manualmente.
          </p>
          <button
            type="button"
            className="console-button"
            onClick={() =>
              void nexusApi
                .openExternalUrl('https://rawg.io/apidocs')
                .catch((err) => setNotice(String(err)))
            }
          >
            Obter chave RAWG
          </button>
          <div className={desktop ? 'grid gap-x-5 gap-y-4 md:grid-cols-2' : 'space-y-4'}>
            {CREDENTIALS.map(([name, label]) => (
              <div
                key={name}
                className={
                  desktop
                    ? 'flex min-w-0 flex-col justify-end border-t border-subtle-border pt-4 md:last:col-span-2'
                    : ''
                }
              >
                <label className="block text-sm font-medium">
                  {label}
                  <input
                    type="password"
                    autoComplete="off"
                    className="my-2 w-full rounded-lg border border-subtle-border bg-elevated p-3 text-ink-primary"
                    aria-label={label}
                    placeholder={
                      status.data?.includes(name)
                        ? 'Configurada — digite para substituir'
                        : 'Não configurada'
                    }
                    value={values[name] ?? ''}
                    onChange={(event) =>
                      setValues((old) => ({ ...old, [name]: event.target.value }))
                    }
                  />
                </label>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="console-button"
                    aria-label={`Salvar ${label}`}
                    disabled={!values[name]?.trim() || credential.isPending}
                    onClick={() => credential.mutate({ name, value: values[name] })}
                  >
                    Salvar {desktop ? label.split(' (')[0] : label}
                  </button>
                  {status.data?.includes(name) && (
                    <button
                      type="button"
                      className="console-button"
                      aria-label={`Remover credencial ${label}`}
                      disabled={credential.isPending}
                      onClick={() => credential.mutate({ name, value: '' })}
                    >
                      Remover credencial
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {!desktop && steamOrganization}
    </section>
  );
}
