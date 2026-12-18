import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ManualGameModal } from '../components/ManualGameModal';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { GameDetail } from '../types/ipc';

const initial = useUiStore.getState();
const item = {
  id: 'app-1',
  game_kind: 'software',
  canonical_title: 'Editor',
  installations: [],
  provider_games: [],
} as unknown as GameDetail;
const client = new QueryClient();
const modal = () =>
  render(
    <QueryClientProvider client={client}>
      <ManualGameModal />
    </QueryClientProvider>,
  );
const originalShow = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  HTMLDialogElement.prototype.showModal = originalShow;
  HTMLDialogElement.prototype.close = originalClose;
  vi.restoreAllMocks();
  useUiStore.setState(initial, true);
  client.clear();
});
it('starts on the selected library tab and posts the chosen category', async () => {
  const save = vi.spyOn(nexusApi, 'addManualGame').mockResolvedValue(item);
  useUiStore.setState({ manualModalOpen: true, softwareOnly: true });
  modal();
  expect(screen.getByRole('radio', { name: 'Aplicativo' })).toBeChecked();
  fireEvent.change(screen.getByLabelText('Nome do aplicativo'), { target: { value: 'Editor' } });
  fireEvent.change(screen.getByLabelText(/Executável/), {
    target: { value: 'C:\\Test\\editor.exe' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar aplicativo' }));
  await waitFor(() => expect(useUiStore.getState().manualModalOpen).toBe(false));
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Editor', is_software: true }),
  );
});
it('uses the stored type on edit and moves the same record to games', async () => {
  const save = vi
    .spyOn(nexusApi, 'updateManualGame')
    .mockResolvedValue({ ...item, game_kind: 'manual' });
  useUiStore.getState().openEditManualGame(item);
  modal();
  expect(screen.getByRole('radio', { name: 'Aplicativo' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Jogo' }));
  fireEvent.change(screen.getByLabelText(/Executável/), {
    target: { value: 'C:\\Test\\editor.exe' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(item.id, expect.objectContaining({ is_software: false })),
  );
  expect(useUiStore.getState().softwareOnly).toBe(false);
});
