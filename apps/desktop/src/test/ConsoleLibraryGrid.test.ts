import { expect, it } from 'vitest';
import { libraryNeighbor } from '../components/ConsoleLibraryGrid';

it('moves by the rendered columns and stays on the row at its horizontal edges', () => {
  for (const columns of [2, 5, 7]) {
    expect(libraryNeighbor(columns, 143, columns, 'left')).toBe(columns);
    expect(libraryNeighbor(columns - 1, 143, columns, 'right')).toBe(columns - 1);
    expect(libraryNeighbor(120, 143, columns, 'down')).toBe(120 + columns);
    expect(libraryNeighbor(120 + columns, 143, columns, 'up')).toBe(120);
  }
});
it('lands on the last item of a short row and keeps selection at the bottom', () => {
  expect(libraryNeighbor(139, 143, 5, 'down')).toBe(142);
  expect(libraryNeighbor(140, 143, 5, 'down')).toBe(140);
  expect(libraryNeighbor(142, 143, 5, 'right')).toBe(142);
});
