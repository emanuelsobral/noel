import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderHeart, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Notice } from '../components/Feedback';
import { BACKLOG_LABELS, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { BacklogStatus, DynamicCollectionRules } from '../types/ipc';
import { dismissPanel } from './usePageMotion';

interface CollectionModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (collectionId: string) => void;
}

const COLORS = ['#4C82FF', '#2FD187', '#F5B749', '#F05D6C', '#A855F7', '#06B6D4', '#EC4899'];

const BACKLOG_OPTIONS: BacklogStatus[] = [
  'never_played',
  'plan_to_play',
  'playing',
  'paused',
  'completed',
  'completed_100',
  'dropped',
  'replaying',
];

export function CollectionModal({ open, onClose, onCreated }: CollectionModalProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [isDynamic, setIsDynamic] = useState(false);

  // Dynamic rules state
  const [installedOnly, setInstalledOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedProviders, setSelectedProviders] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<BacklogStatus[]>([]);
  const [volumeRoot, setVolumeRoot] = useState('');
  const [genre, setGenre] = useState('');
  const [tagId, setTagId] = useState('');
  const [minPlaytimeHours, setMinPlaytimeHours] = useState('');
  const [maxPlaytimeHours, setMaxPlaytimeHours] = useState('');
  const [minAchPct, setMinAchPct] = useState('');
  const [maxAchPct, setMaxAchPct] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: nexusApi.listProviders,
    enabled: open,
  });

  const volumesQuery = useQuery({
    queryKey: ['volumes'],
    queryFn: nexusApi.listVolumes,
    enabled: open,
  });

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: nexusApi.listTags,
    enabled: open,
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const rules: DynamicCollectionRules | null = isDynamic
        ? {
            provider_ids: selectedProviders,
            installed_only: installedOnly,
            favorites_only: favoritesOnly,
            backlog_statuses: selectedStatuses,
            volume_root: volumeRoot || null,
            genre: genre.trim() || null,
            tag_id: tagId || null,
            min_playtime_minutes: minPlaytimeHours.trim()
              ? Math.round(Number(minPlaytimeHours) * 60)
              : null,
            max_playtime_minutes: maxPlaytimeHours.trim()
              ? Math.round(Number(maxPlaytimeHours) * 60)
              : null,
            min_achievement_percent: minAchPct.trim() ? Number(minAchPct) : null,
            max_achievement_percent: maxAchPct.trim() ? Number(maxAchPct) : null,
          }
        : null;

      return nexusApi.createCollection({
        name: name.trim(),
        description: description.trim() || null,
        color,
        is_dynamic: isDynamic,
        rules,
      });
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['collections'] });
      void queryClient.invalidateQueries({ queryKey: ['home-personal-collections'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      setName('');
      setDescription('');
      setErrorMsg(null);
      onCreated?.(created.id);
      onClose();
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    },
  });

  if (!open) return null;

  const activeProviders = (providersQuery.data ?? []).filter(
    (p) =>
      p.implementation_status === 'implemented' ||
      p.implementation_status === 'experimental' ||
      p.total_games_count > 0,
  );

  const toggleProvider = (pid: string) => {
    setSelectedProviders((prev) =>
      prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid],
    );
  };

  const toggleStatus = (st: BacklogStatus) => {
    setSelectedStatuses((prev) =>
      prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st],
    );
  };

  const applyPreset = (preset: 'ready' | 'perfect' | 'almost' | 'unplayed') => {
    setIsDynamic(true);
    setSelectedProviders([]);
    setSelectedStatuses([]);
    setVolumeRoot('');
    setGenre('');
    setTagId('');
    setMinPlaytimeHours('');
    setMaxPlaytimeHours('');
    setMinAchPct('');
    setMaxAchPct('');
    setInstalledOnly(false);
    setFavoritesOnly(false);

    if (preset === 'ready') {
      setName('Prontos para jogar');
      setColor('#2FD187');
      setInstalledOnly(true);
    } else if (preset === 'perfect') {
      setName('Platinados (100%)');
      setColor('#F5B749');
      setMinAchPct('100');
    } else if (preset === 'almost') {
      setName('Quase 100%');
      setColor('#4C82FF');
      setMinAchPct('75');
      setMaxAchPct('99.9');
    } else if (preset === 'unplayed') {
      setName('Backlog Nunca Jogado');
      setColor('#A855F7');
      setMaxPlaytimeHours('0');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Criar nova coleção"
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#232B3D] bg-[#11151E] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232B3D] px-6 py-4">
          <div className="flex items-center gap-2.5">
            {isDynamic ? (
              <Sparkles className="h-5 w-5 text-[#4C82FF]" />
            ) : (
              <FolderHeart className="h-5 w-5 text-[#4C82FF]" />
            )}
            <h2 className="text-base font-semibold text-[#EEF2FA]">Nova Coleção</h2>
          </div>
          <button
            type="button"
            onClick={(e) =>
              dismissPanel(e.currentTarget.closest<HTMLElement>('[role="dialog"]'), onClose)
            }
            aria-label="Fechar"
            className="rounded-lg p-1 text-[#94A0B8] hover:bg-[#1B2233] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) {
              setErrorMsg('Informe o nome da coleção.');
              return;
            }
            createMutation.mutate();
          }}
          className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5"
        >
          {/* Mode selector */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setIsDynamic(false)}
              className={`rounded-xl border p-3 text-left transition ${
                !isDynamic
                  ? 'border-[#4C82FF] bg-[#131E36] text-[#EEF2FA]'
                  : 'border-[#232B3D] bg-[#0D1017] text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <p className="flex items-center gap-1.5 text-xs font-semibold">
                <FolderHeart className="h-3.5 w-3.5 text-[#4C82FF]" />
                Coleção Manual
              </p>
              <p className="mt-1 text-[11px] text-[#6E7C99]">
                Você escolhe manualmente quais jogos pertencem a esta coleção.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setIsDynamic(true)}
              className={`rounded-xl border p-3 text-left transition ${
                isDynamic
                  ? 'border-[#4C82FF] bg-[#131E36] text-[#EEF2FA]'
                  : 'border-[#232B3D] bg-[#0D1017] text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <p className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles className="h-3.5 w-3.5 text-[#2FD187]" />
                Coleção Dinâmica (Steam)
              </p>
              <p className="mt-1 text-[11px] text-[#6E7C99]">
                Atualiza automaticamente com base nas regras escolhidas.
              </p>
            </button>
          </div>

          {isDynamic && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#6E7C99]">Modelos rápidos:</span>
              <button
                type="button"
                onClick={() => applyPreset('ready')}
                className="rounded-md border border-[#232B3D] bg-[#0D1017] px-2 py-1 text-[11px] text-[#CBD5E8] hover:border-[#2FD187]"
              >
                Prontos para jogar
              </button>
              <button
                type="button"
                onClick={() => applyPreset('perfect')}
                className="rounded-md border border-[#232B3D] bg-[#0D1017] px-2 py-1 text-[11px] text-[#CBD5E8] hover:border-[#F5B749]"
              >
                Platinados (100%)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('almost')}
                className="rounded-md border border-[#232B3D] bg-[#0D1017] px-2 py-1 text-[11px] text-[#CBD5E8] hover:border-[#4C82FF]"
              >
                Quase 100% (≥75%)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('unplayed')}
                className="rounded-md border border-[#232B3D] bg-[#0D1017] px-2 py-1 text-[11px] text-[#CBD5E8] hover:border-[#A855F7]"
              >
                Nunca jogados
              </button>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label htmlFor="col-name" className="block text-xs font-medium text-[#CBD5E8]">
                Nome da coleção *
              </label>
              <input
                id="col-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: RPGs Instalados, Zerar em 2026..."
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="col-desc" className="block text-xs font-medium text-[#CBD5E8]">
                Descrição (opcional)
              </label>
              <input
                id="col-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Notas curtas sobre o objetivo desta coleção..."
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[#CBD5E8]">Cor do marcador</span>
              <div className="mt-1.5 flex items-center gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Cor ${c}`}
                    onClick={() => setColor(c)}
                    className={`h-5 w-5 rounded-full transition ${
                      color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-[#11151E]' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          {isDynamic && (
            <div className="space-y-4 rounded-xl border border-[#232B3D] bg-[#0D1017] p-4">
              <p className="text-xs font-semibold text-[#EEF2FA]">
                Regras de atualização automática
              </p>

              <div className="flex flex-wrap gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E8]">
                  <input
                    type="checkbox"
                    checked={installedOnly}
                    onChange={(e) => setInstalledOnly(e.target.checked)}
                    className="rounded border-[#232B3D] bg-[#090B10]"
                  />
                  Apenas instalados
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E8]">
                  <input
                    type="checkbox"
                    checked={favoritesOnly}
                    onChange={(e) => setFavoritesOnly(e.target.checked)}
                    className="rounded border-[#232B3D] bg-[#090B10]"
                  />
                  Apenas favoritos
                </label>
              </div>

              <div>
                <span className="block text-[11px] font-medium text-[#94A0B8]">
                  Plataformas (vazio = todas)
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activeProviders.map((p) => {
                    const active = selectedProviders.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleProvider(p.id)}
                        className={`rounded-md border px-2 py-1 text-[11px] transition ${
                          active
                            ? 'border-[#4C82FF] bg-[#4C82FF]/20 text-[#EEF2FA]'
                            : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-white'
                        }`}
                      >
                        {providerDisplayName(p.id)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-[11px] font-medium text-[#94A0B8]">
                  Status de backlog (vazio = todos)
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {BACKLOG_OPTIONS.map((st) => {
                    const active = selectedStatuses.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => toggleStatus(st)}
                        className={`rounded-md border px-2 py-1 text-[11px] transition ${
                          active
                            ? 'border-[#2FD187] bg-[#2FD187]/20 text-[#EEF2FA]'
                            : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-white'
                        }`}
                      >
                        {BACKLOG_LABELS[st]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="dyn-vol" className="block text-[11px] text-[#94A0B8]">
                    Unidade / Disco
                  </label>
                  <select
                    id="dyn-vol"
                    value={volumeRoot}
                    onChange={(e) => setVolumeRoot(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
                  >
                    <option value="">Qualquer disco</option>
                    {(volumesQuery.data ?? []).map((v) => (
                      <option key={v} value={v}>
                        Unidade {v.replace(/\\+$/, '')}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="dyn-genre" className="block text-[11px] text-[#94A0B8]">
                    Gênero contém
                  </label>
                  <input
                    id="dyn-genre"
                    type="text"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    placeholder="Ex.: RPG, Action"
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA] placeholder:text-[#5B6780]"
                  />
                </div>

                <div>
                  <label htmlFor="dyn-tag" className="block text-[11px] text-[#94A0B8]">
                    Tag personalizada
                  </label>
                  <select
                    id="dyn-tag"
                    value={tagId}
                    onChange={(e) => setTagId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
                  >
                    <option value="">Qualquer tag</option>
                    {(tagsQuery.data ?? []).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="dyn-min-pt" className="block text-[11px] text-[#94A0B8]">
                    Mín. horas
                  </label>
                  <input
                    id="dyn-min-pt"
                    type="number"
                    min="0"
                    step="0.5"
                    value={minPlaytimeHours}
                    onChange={(e) => setMinPlaytimeHours(e.target.value)}
                    placeholder="0"
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
                  />
                </div>
                <div>
                  <label htmlFor="dyn-max-pt" className="block text-[11px] text-[#94A0B8]">
                    Máx. horas
                  </label>
                  <input
                    id="dyn-max-pt"
                    type="number"
                    min="0"
                    step="0.5"
                    value={maxPlaytimeHours}
                    onChange={(e) => setMaxPlaytimeHours(e.target.value)}
                    placeholder="∞"
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
                  />
                </div>
                <div>
                  <label htmlFor="dyn-min-ach" className="block text-[11px] text-[#94A0B8]">
                    Mín. conq. (%)
                  </label>
                  <input
                    id="dyn-min-ach"
                    type="number"
                    min="0"
                    max="100"
                    value={minAchPct}
                    onChange={(e) => setMinAchPct(e.target.value)}
                    placeholder="0"
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
                  />
                </div>
                <div>
                  <label htmlFor="dyn-max-ach" className="block text-[11px] text-[#94A0B8]">
                    Máx. conq. (%)
                  </label>
                  <input
                    id="dyn-max-ach"
                    type="number"
                    min="0"
                    max="100"
                    value={maxAchPct}
                    onChange={(e) => setMaxAchPct(e.target.value)}
                    placeholder="100"
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
                  />
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <Notice className="my-2" tone="error">
              {errorMsg}
            </Notice>
          )}

          <div className="flex justify-end gap-2 border-t border-[#232B3D] pt-4">
            <button
              type="button"
              onClick={(e) =>
                dismissPanel(e.currentTarget.closest<HTMLElement>('[role="dialog"]'), onClose)
              }
              className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-lg action-accent px-4 py-2 text-xs font-semibold"
            >
              {createMutation.isPending ? 'Criando...' : 'Criar coleção'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
