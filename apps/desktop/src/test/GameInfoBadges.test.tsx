import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { GameInfoBadges } from '../components/GameInfoBadges';

function source(data: unknown, provider_id = 'steam') {
  return { provider_id, commercial_origin: null, source_metadata_json: JSON.stringify(data) };
}

it.each([
  ['full', 'Suporte total a controle'],
  ['partial', 'Suporte parcial a controle'],
  [true, 'Compatível com controle'],
  ['none', 'Sem suporte a controle'],
  [false, 'Controle não informado'],
] as const)('interpreta controle %s sem inventar suporte', (value, label) => {
  render(<GameInfoBadges sources={[source({ controller_support: value })]} />);
  expect(screen.getByText(label)).toBeVisible();
});

it('separa plataformas, remove duplicatas e respeita a loja selecionada', () => {
  const steam = source({
    controller_support: 'partial',
    features: ['Controller Support', 'Single Player', 'co-op', 'Coop', null],
  });
  const epic = source(
    { epic_cloud_saves: true, controller_support: 'full', features: ['Multiplayer'] },
    'epic',
  );
  const sources = [steam, steam, epic];
  const view = render(<GameInfoBadges sources={sources} selected="steam" />);
  expect(screen.getByText('Steam')).toBeVisible();
  expect(screen.getByText(/Suporte parcial a controle/)).toBeVisible();
  expect(screen.getByText('Cooperativo')).toBeVisible();
  expect(screen.getByText('Um jogador')).toBeVisible();
  expect(screen.queryByText('Multijogador')).toBeNull();
  view.rerender(<GameInfoBadges sources={sources} selected="epic" tv />);
  expect(screen.getByText('Nuvem da Epic')).toBeVisible();
  expect(screen.getByText(/Suporte total a controle/)).toBeVisible();
  expect(screen.getByText('Multijogador')).toBeVisible();
  expect(screen.queryByText('Cooperativo')).toBeNull();
});

it('mantém o console de origem sem presumir suporte por emulação', () => {
  const game = source({ system_name: 'PlayStation' }, 'classics');
  render(<GameInfoBadges sources={[{ ...game, source_metadata_json: '{' }, game]} />);
  expect(screen.getByText('PlayStation')).toBeVisible();
  expect(screen.getByText('Controle não informado')).toBeVisible();
});
