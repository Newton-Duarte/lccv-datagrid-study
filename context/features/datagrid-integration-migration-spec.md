# DataGrid integration migration specification

## Status and purpose

This specification records the approved migration policies and the original
pre-migration baseline. The [README](../../README.md) describes the current
showcase behavior and verification commands.

The showcase must migrate to the current `sbwb-ds-v2-aggrid` public editor and
form contracts while preserving its local, Excel-like `pt-BR` user screen.
The migration should remove app workarounds only after the corresponding
library behavior has browser evidence. It must keep the form as the sole owner
of accepted rows and must not turn the grid into a second form.

## Baseline evidence (pre-migration, not future verification)

The reviewed artifact is a different byte artifact with the same package name
and version as the original review. It must be treated as `0.1.0` plus bytes,
not as a semver upgrade.

| Item | Pre-migration result |
| --- | --- |
| Current tarball | `sbwb-ds-v2-aggrid-0.1.0.tgz` |
| Current tarball SHA-256 | `0f90bb7f89d5074ccd77eb4c28674cfb71d4f2e2cf3eb022ee228b094caf7f8e` |
| Original review artifact | SHA-256 `0583b670c8006fa54a900009c5b4a8139917fd08d7dbc7f29c6e8b0a792f0181` |
| Installed peers | AG Grid Community/React and locale `36.3.0`; React/DOM `19.3.1` |
| Package installation | Lock integrity updated; all 24 installed package files match the current tarball exactly |
| `npm run lint` | PASS |
| `npm test` | PASS, 2 Node test files |
| `npm run build` | FAIL: removed `EditorRegistry` at `src/features/users/grid/editor-types.ts:2` |
| Browser verification | Not run for this migration baseline |

The build failure is expected migration evidence, not a claim about the final
application. The current package exposes `SpreadsheetRegisterEditor`,
`SpreadsheetEditorRegistration`, `useSpreadsheetEditor`, and
`SpreadsheetEditorStore`; it does not export the old `EditorRegistry` or the
old optional bridge shape.

The installed guide also records exact peer combinations checked locally by
the maintainers. That matrix was reviewed, not rerun here; it is not evidence
that this app's browser flows or every version in the peer range have passed.

## Goals, non-goals, and guardrails

### Goals

- Use only the package's public `DataGrid`, Spreadsheet, renderer, editor, and
  validation APIs plus documented public peer APIs.
- Keep one React Hook Form owner using Zod and `zodResolver`.
- Publish accepted edits synchronously by stable domain ID and return the
  matching adapter acknowledgment.
- Make active-editor state observable without AG Grid DOM tracking.
- Keep Save, Discard, add-row behavior, validation, and baseline semantics
  explicit and testable.
- Preserve the Design System shell, shared `AppSelect`/`AppDatePicker`, ISO
  calendar dates, BRL formatting, and all `pt-BR` labels.

### Non-goals and prohibitions

- No backend, API, storage, async persistence, or new delete UI.
- No Actions column; editing remains inline and spreadsheet-like.
- No dedicated select/date editor feature is being added in this migration.
- No ui-core DatePicker repair is included; its controlled raw-draft limitation
  remains documented as a separate owner concern.
- No private package imports, private AG Grid selectors in production glue,
  legacy theme CSS, or CSS hacks against private library internals.
- No backwards compatibility layer for the old `EditorRegistry` or optional
  `EditorDraftBridge` protocol. Migrate consumers to the required current
  protocol instead.

## Public API inventory used by the migration

The supported boundary is `DataGrid`, `useSpreadsheet`,
`createImmutableDataAdapter`, `SpreadsheetTextEditor`,
`SpreadsheetNumberEditor`, `SpreadsheetCellRenderer`, `SpreadsheetCell`,
`SpreadsheetCellValidationAttachment`, `useSpreadsheetEditor`, and the public
types in `sbwb-ds-v2-aggrid`. `ColDef`, `GridApi`, `useGridCellEditor`, and
reactive editor props remain public peer imports from their owning packages.

The current editor contract requires `getSnapshot`, `subscribe`, `prepare`,
`showIssues`, `close`, `cancel`, `focus`, and `ownsTarget`. Registration returns
an object with `sessionId`, `unregister`, `finishEditing`, and `cancelEditing`;
it is not itself a cleanup callback. `spreadsheet.editor` is a stable external
store suitable for `useSyncExternalStore`.

`finishEditing()` returns `applied`, `unchanged`, `rejected`, or `cancelled`.
Only `applied` and `unchanged` may proceed to application snapshot validation.
Contract errors and uncertain publication are separate failures and must not be
automatically retried or described as a clean rejection.

## Review-to-file migration map

Abbreviated feature paths in both file tables are relative to
`src/features/users/`.

| Existing review spec | Exact application candidates | Migration outcome |
| --- | --- | --- |
| 01 — first-key text | `src/features/users/components/editors/first-key-text-editor.tsx`; `src/features/users/grid/user-columns.tsx` | Remove the wrapper only after standard editor parity is proven in the browser. |
| 02 — empty fill handle | `src/features/users/components/user-cell-content.tsx`; `src/features/users/users.css` | Remove the `min-height`/content workaround after empty/null geometry tests; retain unrelated app-owned focus and density styling. |
| 03 — editor lifecycle | `src/features/users/grid/editor-types.ts`; `hooks/use-editor-draft.ts`; `hooks/use-pending-grid-draft.ts`; `hooks/use-user-spreadsheet.ts`; `hooks/use-users-form.ts`; `components/user-grid.tsx`; role/date editors | Replace old bridge, DOM draft detection, and raw stop orchestration with the required public lifecycle. |
| 04 — validation/accessibility | `hooks/use-user-spreadsheet.ts`; `components/user-cell-content.tsx`; `utils/validation.ts`; `components/users-error-summary.tsx` | Use typed stable-address validation and library attachment; preserve the app summary and visibility policy. |
| 08 — locale/peers | `package-lock.json`; `hooks/use-user-spreadsheet.ts`; locale imports/configuration | Keep the `36.3.0` peer and `AG_GRID_LOCALE_PT_BR`; no language-switch feature is added. |
| 09 — RHF integration | `hooks/use-users-form.ts`; `hooks/use-user-spreadsheet.ts`; `schema.ts`; `utils/user-record.ts`; `components/users-page.tsx` | Align Save/Discard, field-array ownership, synchronous publication, versioning, acknowledgment, and validation with the current guide. |

Specs 05–07 remain useful context for the existing select/date composition,
but do not authorize adding new editor types. Their popup and draft behavior is
migrated through spec 03 and validated through the acceptance checklist below.

## Behavioral contract to preserve

The application owns one RHF form for `users`, row membership, dirty state, and
Zod validation, plus a separate cloned saved baseline. The adapter is created
once, reads a cloned snapshot synchronously,
finds rows by domain `id`, writes changed leaf fields with RHF, advances its
version, and publishes the exact acknowledgment before returning. React's
projection is derived with `useWatch` and never becomes the commit authority.

`name`, `role`, `birthDate`, and `salary` retain their current stored types.
Dates remain ISO `YYYY-MM-DD` strings and display as `DD/MM/YYYY` without UTC
shifts. The localized salary binding stores finite numbers or `null` and displays
amounts in BRL. Inline edits reject a blank or whitespace-only name and a blank,
negative, or malformed salary. Zero is valid. Bulk operations may leave a name
or salary blank or publish a parsed negative salary. Zod checks accepted values
from those operations and incomplete rows before Save updates the baseline.

Grid labels, controls, validation messages, and currency formatting remain
Brazilian Portuguese. Existing Design System controls and their public props
remain the visual source of truth. No browser language-switch behavior is added.

## Required migration behavior

### 1. Standard and custom editor lifecycle

1. Verify the current `SpreadsheetTextEditor` preserves a printable first key,
   including an empty cell, while F2 and double-click retain the accepted value.
   Include Escape, Enter, Tab, modified keys, and IME composition in the browser
   proof before deleting `FirstKeyTextEditor`.
2. Replace `EditorRegistry` and `useEditorDraft` with the required
   `SpreadsheetRegisterEditor`/`useSpreadsheetEditor` integration. Pass a real
   `CellAddress`; use the returned registration's explicit `unregister()` and
   identity-scoped commands. Do not return the registration object as an effect
   cleanup function.
3. Give Role and Date editors helper-owned draft snapshots, preparation,
   validation issues, composition state, focus, and ownership for both inline
   and portaled popup roots. Keep `useGridCellEditor` validation callbacks for
   the native editor contract.
4. Preserve the current control behavior: Role commits the stored enum string;
   Date commits the stored ISO string; Escape cancels; Enter/Tab complete once;
   popup selection commits before the editor closes; and popup ownership does
   not leak shortcuts to the grid.
5. The helper's `close` and `cancel` callbacks may call
   `api.stopEditing(true)` as authorized cleanup after applied/unchanged
   completion, intentional rejected-revert closure, or cancellation. This raw
   stop is never a publication path, the Save implementation, or a way for the
   editor to claim `applied`.

### 2. Observable pending state and actions

- Subscribe to the stable `spreadsheet.editor` with `useSyncExternalStore`.
  Keep semantic editor pending state separate from RHF `isDirty`; a formatting-
  only or equal-value edit is `unchanged` and creates no history command.
- Remove `usePendingGridDraft`, host `onInputCapture`, `readActiveEditorValue`,
  AG Grid row/cell selectors, and manual `cellEditingStopped` Save inference.
  Production behavior must not depend on grid markup, virtualization timing, or
  an input event arriving before a button click.
- Register the actual Save, Discard, and Add controls with
  `registerEditorAction` before blur. Register Retry only when that control
  exists. Register these buttons with `complete` intent to hold the draft
  through pointer-down, and unregister by identity. Disabled controls must
  preserve the draft.
- Save, Retry, and Add attempt completion on activation. Discard cancels in
  its click handler, which also handles keyboard activation. A secondary
  click or release outside Discard preserves the draft.

### 3. Invalid-draft policy

Use `editing: { retainInvalidDrafts: true }` with effective `block` validation.
Invalid Save, Enter, Tab, and click-away must retain the exact raw draft and its
descriptions. Refresh AG Grid's native validation feedback while the editor
is open. A corrected value must be able to commit even when an older
accepted-value error remains visible until the next validation pass.

Escape cancels the cell draft and restores normal keyboard navigation; it does
not discard accepted form changes. Correcting a rejected draft does not retry
Save automatically. A rejected attempt must settle promptly and release the
application's busy state without waiting for the editor to unmount.

### 4. Save and Discard

Save must await `controller.finishEditing()`, inspect its outcome, and stop on
`rejected` or `cancelled`. After `applied`/`unchanged`, clone the complete form
snapshot, run RHF/Zod validation outside the Spreadsheet commit, and update the
saved baseline/defaults only after validation succeeds. Preserve the baseline on
validation failure, contract error, uncertain publication, or cancellation;
never auto-retry an uncertain publication. Capture the snapshot before async
validation and guard against newer state replacing it.

Discard must cancel the active editor, restore a clone of the saved baseline
including row membership, clear acknowledgment, advance the adapter version,
and call `controller.synchronize()` even when restored values are equal. This
clears stale Undo/Redo and re-establishes accepted editor observations.

Keep the Spreadsheet mounted to preserve sorting, filtering, and resized
widths. Close the cancelled editor and popup, and reconcile focus and
selection against the restored rows so removed draft rows cannot remain active.

### 5. Dynamic rows

The form owner should use `useFieldArray` for dynamic rows with
`shouldUnregister: false`. RHF field keys are rendering keys; domain IDs remain
the only grid/application identity. Add creates a fresh domain ID, completes
the active editor first, appends a complete draft, synchronizes topology, and
uses `shouldFocus: false` while the grid reveals/focuses the new name cell.
Abort add on rejected/cancelled completion. Keep the current explicit policy
that adding clears filters/sort to reveal the row; do not introduce a new
delete feature. Structural changes advance version and invalidate stale history.

### 6. Validation and accessibility

- Capture typed values checked by the resolver and expose them through
  `getCellValidation({ rowId, columnId })`. Guard async/requested validation by
  data version and request identity, including same-value ABA sequences; stale
  callbacks must not restore old errors.
- Keep that lookup synchronous and pure, and replace its callback when results
  or error visibility change. Associate each message with the captured checked
  value, not a fresh `getValues()` read that could label an old error as current.
- Keep touched-only versus Save/show-all visibility, the Zod schema, focus/reveal
  behavior, and the Portuguese DS `Alert` summary application-owned.
- If app-owned invalid cell styling remains, use the same current-value
  applicability rules as the validation metadata so stale errors cannot keep
  corrected cells visually invalid.
- Replace `syncCellAccessibility`'s document query, `WeakSet`, subtree
  `MutationObserver`, forced refresh, and `0/50ms` timers. The host should be
  instance-scoped and the default renderer should carry the accepted-value
  attachment automatically. A retained full custom renderer must explicitly
  mount `SpreadsheetCellValidationAttachment` with public params.
- Compose `useSpreadsheetEditor().getInputValidationProps()` and
  `validationDescriptions` with `useGridCellEditor`'s `getValidationErrors`.
  Keep editor-local draft errors separate from accepted-value errors; a stale
  accepted error must not block a valid correction.
- For `getValidationElement(tooltip)`, distinguish the input used as the
  tooltip anchor from a separate wrapper used as AG Grid's styling target.
  Preserve consumer descriptions and invalid state through the helper instead
  of letting AG Grid's styling target overwrite the input metadata.
- Preserve independent summary IDs while accepting helper-generated input IDs.
  Update browser checks so every `aria-describedby` token resolves, rather than
  requiring the old `user-error-*` or `user-date-editor-error` DOM shape.

### 7. Empty-cell and style workarounds

After the updated library's empty-string, `null`, empty-fragment, custom-empty,
and resized-row browser tests pass, remove the app `UserCellContent` minimum
height workaround. Preserve any separately required app-owned focus ring,
density, layout, and error styling. The acceptance test must prove no filler
text or artificial content enters copy, fill, or stored values.

## Ordered implementation phases

1. **Contract migration:** update editor types and custom editors together;
   install action targets, helper registration, composition, popup ownership,
   and completion outcomes before removing old event glue.
2. **Form and validation:** replace pending detection, implement stable editor
   subscription, move Save/Discard to outcome-based control flow, and migrate
   typed stable-address validation with stale-result guards.
3. **Workaround removal/reset policy:** prove standard first-key and empty-cell
   behavior, then remove their wrappers; test mounted Discard before removing
   `gridInstanceKey`.
4. **Verification and documentation:** run all checks, browser flows, and
   isolated-instance/virtualization scenarios; update README/context references
   that describe removed workarounds or old bridge APIs.

## File impact and documentation cleanup

| Area | Existing paths | Expected change |
| --- | --- | --- |
| Editor contracts | `src/features/users/grid/editor-types.ts`, `hooks/use-editor-draft.ts` | Replace removed type/bridge with public helper and registration lifecycle. |
| Role/date | `components/editors/role-editor.tsx`, `date-editor.tsx` | Preserve DS controls; move draft/composition/portal ownership to helper. |
| Spreadsheet hook | `hooks/use-user-spreadsheet.ts`, `components/user-grid.tsx` | Remove DOM draft/accessibility glue; expose current public controls and validation. |
| Form owner | `hooks/use-users-form.ts`, `components/users-page.tsx` | Outcome-based Save/Discard/Add, mounted reset, and field-array ownership. |
| Action controls | `components/users-footer.tsx`, `components/users-header.tsx`, `grid/types.ts` | Expose actual DS button elements for action registration, cleanup, and typed completion results. |
| Renderer/style | `components/user-cell-content.tsx`, `users.css` | Remove only proven empty-cell workaround; retain app-owned visual states. |
| Validation | `utils/validation.ts`, `components/users-error-summary.tsx` | Preserve app summary; align stable IDs/descriptions with helper attachment. |
| Docs/tests | `README.md`, `context/*.md`, `scripts/verify-users-browser.js` | Remove stale workaround/bridge claims; replace brittle ID assumptions with public behavior assertions. |

## Acceptance checklist (future verification)

- [ ] First-key typing works in filled and empty text cells; F2, double-click,
  Escape, Enter, Tab, modified keys, IME, and no duplicate character are proven.
- [ ] Empty/null/custom-empty cells keep the handle inside the resized row with
  no artificial child content or copied filler.
- [ ] Active valid Save commits the final draft; invalid retained drafts stay
  visible and block baseline update; cancelled/rejected Save aborts cleanly with
  clear status and busy state.
- [ ] Save with an unchanged active editor still saves unrelated dirty rows and
  creates no history command for the unchanged cell.
- [ ] Save/Retry/Discard/Add pointer and keyboard activation handles popup focus,
  disabled actions, cleanup, and no premature commit. Secondary clicks and
  pointer release outside Discard preserve the draft.
- [ ] Role/date popup selection, Enter/Tab/Escape, composition, focus ownership,
  helper completion, and authorized cancellation work without clipping. Space
  on the selected role completes the editor, and Tab after a changed date opens
  the next editor.
- [ ] Stale validation callbacks, same-value ABA, virtualization, two grid
  instances, old accepted errors, corrected drafts, local errors, and resolved
  `aria-describedby` descriptions are covered.
- [ ] Add after sort/filter completes first, creates a fresh ID, reveals/focuses
  the row, and synchronizes topology; partial paste/fill and salary malformed,
  negative, null, zero, and BRL cases retain existing semantics.
- [ ] Discard restores values and rows, invalidates Undo/Redo even for equal
  values, and preserves the tested mounted-view policy for sort/filter/width.
- [ ] DS focus, selection, error, cell density, and popup styling regressions
  pass without private AG Grid CSS or DOM glue in production code.
- [ ] `rg` finds no `EditorRegistry`, `usePendingGridDraft`, `onInputCapture`,
  manual Save `cellEditingStopped`, or old bridge cleanup in the migrated path.
- [ ] `npm run lint`, `npm test`, `npm run build`, browser verification, and
  whitespace checks pass against the migrated application.

## References

- [Installed package overview](../../node_modules/sbwb-ds-v2-aggrid/docs/llms.txt)
- [Consumer rules](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/AGENTS.md)
- [Editor lifecycle](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/editor-lifecycle.md)
- [Spreadsheet mode](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/spreadsheet-mode.md)
- [Public API reference](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/api-reference.md)
- [React Hook Form integration](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/react-hook-form.md)
- [Locale guide](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/locale.md)
- [Standard grid and peers](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/standard-grid.md)
- [Custom renderer and validation attachment](../../node_modules/sbwb-ds-v2-aggrid/docs/consumer/custom-renderer.md)
- [Original integration review](../../docs/reviews/2026-12-02-sbwb-ds-v2-aggrid-integration-review.md)
