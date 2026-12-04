// MOJO: Excel-style "filter by value" popup for table column headers.
import {
  menu,
  type MenuConfig,
  popMenu,
  type PopupTarget,
} from '@blocksuite/affine-components/context-menu';
import { computed } from '@preact/signals-core';
import { html } from 'lit';

import {
  cellFilterKeys,
  columnValueFilterClearAll,
  columnValueFilterSet,
  EMPTY_KEY,
  normalizeFilterKeys,
} from '../../core/view-manager/column-value-filter.js';
import type { Property } from '../../core/view-manager/property.js';
import type { SingleView } from '../../core/view-manager/single-view.js';

const EMPTY_LABEL = '(Vacío)';

const distinctValues = (view: SingleView, property: Property) => {
  const counts = new Map<string, { label: string; count: number }>();
  for (const row of view.rowsRaw$.value) {
    const cell = view.cellGetOrCreate(row.rowId, property.id);
    const seen = new Set<string>();
    for (const { key, label } of cellFilterKeys(cell, true)) {
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { label: label || EMPTY_LABEL, count: 1 });
    }
  }
  return [...counts.entries()]
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => {
      if (a.key === EMPTY_KEY) return 1;
      if (b.key === EMPTY_KEY) return -1;
      // dates sort chronologically by key (yyyy-MM); everything else by label
      const byKey = /^\d{4}-\d{2}$/.test(a.key) && /^\d{4}-\d{2}$/.test(b.key);
      return byKey
        ? a.key.localeCompare(b.key)
        : a.label.localeCompare(b.label, undefined, { numeric: true });
    });
};

export const popColumnValueFilter = (
  target: PopupTarget,
  view: SingleView,
  property: Property,
  columnOptions?: () => void
) => {
  const selected$ = computed(
    () =>
      new Set(
        normalizeFilterKeys(
          property.type$.value,
          view.columnValueFilter$.value[property.id] ?? []
        )
      )
  );
  const toggle = (key: string) => {
    const next = new Set(selected$.value);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    columnValueFilterSet(view.id, property.id, [...next]);
  };

  const valueItems: MenuConfig = menu.dynamic(() =>
    distinctValues(view, property).map(v =>
      menu.checkbox({
        name: v.label,
        checked: computed(() => selected$.value.has(v.key)),
        postfix: html`<span
          style="margin-left:auto;padding-left:8px;color:var(--affine-text-secondary-color);font-size:12px"
          >${v.count}</span
        >`,
        select: () => {
          toggle(v.key);
          return false;
        },
      })
    )
  );

  popMenu(target, {
    options: {
      title: { text: `Filtrar: ${property.name$.value}` },
      search: { placeholder: 'Buscar valor…' },
      items: [
        menu.dynamic(() => {
          const active = selected$.value.size > 0;
          const othersActive = Object.keys(view.columnValueFilter$.value).some(
            id => id !== property.id
          );
          const items: MenuConfig[] = [];
          if (columnOptions) {
            items.push(
              menu.action({
                name: 'Opciones de columna…',
                select: () => {
                  // let this popup close before opening the column menu
                  requestAnimationFrame(() => columnOptions());
                },
              })
            );
          }
          if (active) {
            items.push(
              menu.action({
                name: 'Quitar filtro de esta columna',
                closeOnSelect: false,
                select: () => {
                  columnValueFilterSet(view.id, property.id, undefined);
                  return false;
                },
              })
            );
          }
          if (othersActive) {
            items.push(
              menu.action({
                name: 'Quitar todos los filtros',
                closeOnSelect: false,
                select: () => {
                  columnValueFilterClearAll(view.id);
                  return false;
                },
              })
            );
          }
          return items.length ? [menu.group({ items })] : [];
        }),
        menu.group({ items: [valueItems] }),
      ],
    },
  });
};

export const isColumnValueFiltered = (view: SingleView, propertyId: string) =>
  (view.columnValueFilter$.value[propertyId]?.length ?? 0) > 0;
