import { FolderGit2, Gamepad2, Globe, Monitor, Rocket } from 'lucide-react';

interface ProviderIconProps {
  providerId: string | null | undefined;
  className?: string;
}

export function ProviderIcon({ providerId, className = 'h-3.5 w-3.5' }: ProviderIconProps) {
  const id = (providerId ?? '').toLowerCase();

  switch (id) {
    case 'steam':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M12 2a10 10 0 0 0-9.96 9.15l5.35 2.21a2.85 2.85 0 0 1 1.61-.49l2.42-3.51v-.05a3.85 3.85 0 1 1 3.85 3.85h-.09l-3.45 2.46a2.87 2.87 0 0 1-5.64.59l-3.77-1.56A10 10 0 1 0 12 2Zm-3.68 15.13 1.24.51a2.12 2.12 0 0 0 3.93-1.08 2.13 2.13 0 0 0-2.12-2.12c-.16 0-.31.02-.46.05l1.28.53a1.57 1.57 0 1 1-1.2 2.9l-2.67-1.1v.31Zm6.95-5.82a2.57 2.57 0 1 0 0-5.14 2.57 2.57 0 0 0 0 5.14Zm0-.96a1.61 1.61 0 1 1 0-3.22 1.61 1.61 0 0 1 0 3.22Z" />
        </svg>
      );
    case 'epic':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
        >
          <path d="M5 3.5h14v13.2L12 21l-7-4.3V3.5Z" />
          <path d="M9.2 8.2h5.6M9.2 12h4.4M9.2 15.6h5.6M9.2 8.2v7.4" />
        </svg>
      );
    case 'gog':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
        >
          <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />
          <circle cx="9.2" cy="12" r="2.2" />
          <circle cx="14.8" cy="12" r="2.2" />
        </svg>
      );
    case 'xbox':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
        >
          <circle cx="12" cy="12" r="9.5" />
          <path d="M6.8 6.8c2.6 1.5 6.4 5.3 10.4 10.4" />
          <path d="M17.2 6.8c-2.6 1.5-6.4 5.3-10.4 10.4" />
        </svg>
      );
    case 'ubisoft':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
        >
          <path d="M12 3a9 9 0 1 0 8.5 6.1A6.5 6.5 0 1 0 14 18a4 4 0 1 0-3-6.6" />
        </svg>
      );
    case 'ea':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
        >
          <circle cx="12" cy="12" r="9.5" />
          <path d="M7.5 14.5h3.5M8.2 12h3.2M9 9.5h3.5M13.5 14.5l2.2-5 1.8 5M14.3 13h2.4" />
        </svg>
      );
    case 'battlenet':
      return <Globe className={className} />;
    case 'hydra':
      return <FolderGit2 className={className} />;
    case 'recomps':
      return <Rocket className={className} />;
    case 'classics':
      return <Gamepad2 className={className} />;
    default:
      return <Monitor className={className} />;
  }
}
