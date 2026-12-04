// MOJO: per-user "Excel style" column value filter.
//
// Unlike the view filters (stored in the doc and shared with everyone, and
// only editable by people with write access), these filters live only in the
// current browser. Any user, including Readers, can filter a table by the
// values of any column without changing what other people see.
import type { UserService } from '@blocksuite/affine-shared/services';
import { signal, type Signal } from '@preact/signals-core';
import { format } from 'date-fns';

import type { Cell } from './cell.js';

/** propertyId -> list of allowed keys. Missing/empty = no filter on that column. */
export type ColumnValueFilter = Record<string, string[]>;

export const EMPTY_KEY = '';

const STORAGE_PREFIX = 'mojo:column-value-filter:';

const store = new Map<string, Signal<ColumnValueFilter>>();

const load = (viewId: string): ColumnValueFilter => {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_PREFIX + viewId);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as ColumnValueFilter;
    }
  } catch {
    // storage unavailable or corrupted: start empty
  }
  return {};
};

const save = (viewId: string, value: ColumnValueFilter) => {
  try {
    if (Object.keys(value).length === 0) {
      globalThis.localStorage?.removeItem(STORAGE_PREFIX + viewId);
    } else {
      globalThis.localStorage?.setItem(
        STORAGE_PREFIX + viewId,
        JSON.stringify(value)
      );
    }
  } catch {
    // ignore
  }
};

export const columnValueFilterSignal = (
  viewId: string
): Signal<ColumnValueFilter> => {
  let s = store.get(viewId);
  if (!s) {
    s = signal(load(viewId));
    store.set(viewId, s);
  }
  return s;
};

export const columnValueFilterSet = (
  viewId: string,
  propertyId: string,
  keys: string[] | undefined
) => {
  const s = columnValueFilterSignal(viewId);
  const next = { ...s.value };
  if (!keys || keys.length === 0) {
    delete next[propertyId];
  } else {
    next[propertyId] = keys;
  }
  s.value = next;
  save(viewId, next);
};

export const columnValueFilterClearAll = (viewId: string) => {
  const s = columnValueFilterSignal(viewId);
  s.value = {};
  save(viewId, {});
};

const DATE_TYPES = new Set(['date', 'created-time', 'modified-time']);
const USER_TYPES = new Set(['member', 'created-by', 'updated-by']);

// The user service is carried by the column's logical type (t.user or
// t.array(t.user)), so data-view can resolve names without depending on the
// editor host.
const userServiceOf = (cell: Cell): UserService | undefined => {
  const variable = cell.view.vars$.value.find(v => v.id === cell.propertyId);
  const type = variable?.type as
    | {
        data?: { userService?: UserService };
        element?: { data?: { userService?: UserService } };
      }
    | undefined;
  return type?.element?.data?.userService ?? type?.data?.userService;
};

const userLabel = (service: UserService | undefined, id: string) => {
  if (!service) return id;
  const info = service.userInfo$(id).value;
  if (!info) {
    // not fetched yet: ask for it; the popup re-renders when it arrives
    if (!service.isLoading$(id).value) {
      queueMicrotask(() => service.revalidateUserInfo(id));
    }
    return 'Cargando…';
  }
  if ('removed' in info && info.removed) return 'Usuario eliminado';
  return ('name' in info && info.name) || id;
};

/**
 * Keys saved before user columns were split per user were stored as
 * "id1,id2". Expand them so an old saved filter doesn't hide every row.
 */
export const normalizeFilterKeys = (propertyType: string, keys: string[]) =>
  USER_TYPES.has(propertyType) ? keys.flatMap(k => k.split(',')) : keys;

export type FilterKey = { key: string; label: string };

/**
 * The keys a cell contributes to the column filter.
 * - multi-select: one key per tag
 * - member / created-by / updated-by: one key per user id, labelled by name
 * - date-like: one key per month (yyyy-MM), so "filter by month" works
 * - everything else: its string value
 * Empty cells produce EMPTY_KEY.
 */
export const cellFilterKeys = (cell: Cell, withLabels = false): FilterKey[] => {
  const property = cell.property;
  const raw = cell.value$.value as unknown;
  const type = property.type$.value;

  if (DATE_TYPES.has(type)) {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return [{ key: format(raw, 'yyyy-MM'), label: format(raw, 'MMMM yyyy') }];
    }
    return [{ key: EMPTY_KEY, label: '' }];
  }

  if (USER_TYPES.has(type)) {
    const ids = (Array.isArray(raw) ? raw : [raw]).filter(
      (v): v is string => typeof v === 'string' && v.length > 0
    );
    if (ids.length === 0) return [{ key: EMPTY_KEY, label: '' }];
    // labels are only needed to render the popup; filtering compares ids
    const service = withLabels ? userServiceOf(cell) : undefined;
    return [...new Set(ids)].map(id => ({
      key: id,
      label: withLabels ? userLabel(service, id) : id,
    }));
  }

  const options = (property.data$.value as { options?: unknown } | undefined)
    ?.options;
  if (Array.isArray(raw) && Array.isArray(options)) {
    const names = raw
      .map(id => {
        const opt = (options as { id: string; value: string }[]).find(
          o => o.id === id
        );
        return opt?.value?.trim();
      })
      .filter((v): v is string => !!v);
    if (names.length === 0) return [{ key: EMPTY_KEY, label: '' }];
    return names.map(n => ({ key: n, label: n }));
  }

  const str = (cell.stringValue$.value ?? '').trim();
  return [{ key: str, label: str }];
};
