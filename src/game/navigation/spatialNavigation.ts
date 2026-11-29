import type { NavDirection } from './types';

export type GridLayout = {
  index: number;
  col: number;
  row: number;
  cols: number;
  rows: number;
};

export function layoutGridIndex(index: number, cols: number, total: number): GridLayout {
  const safeCols = Math.max(1, cols);
  return {
    index,
    col: index % safeCols,
    row: Math.floor(index / safeCols),
    cols: safeCols,
    rows: Math.ceil(total / safeCols),
  };
}

/** Returns a chrome focus target when direction cannot move within the grid. */
export function gridExitFocus(
  layout: GridLayout,
  dir: NavDirection,
  exits: Partial<Record<NavDirection, string>>
): string | null {
  if (dir === 'left' && layout.col === 0 && exits.left) return exits.left;
  if (dir === 'right' && layout.col === layout.cols - 1 && exits.right) return exits.right;
  if (dir === 'up' && layout.row === 0 && exits.up) return exits.up;
  if (dir === 'down' && layout.row >= layout.rows - 1 && exits.down) return exits.down;
  return null;
}