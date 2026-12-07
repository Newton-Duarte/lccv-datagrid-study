# DataGrid Integration Migration Implementation Plan

**Goal**

Migrate the Cadastro de Usuários showcase to the installed DataGrid public contracts while preserving inline editing, local session state, and the Brazilian Portuguese UI.

**Architecture**

The stable Spreadsheet adapter reads and writes the one React Hook Form owner through domain row IDs. The Spreadsheet owns editor sessions and their outcomes. The form owns validation, row membership, and the saved baseline.

**Spec**

[DataGrid integration migration specification](../../../context/features/datagrid-integration-migration-spec.md)

## Baseline and approved policies

The local `sbwb-ds-v2-aggrid-0.1.0.tgz` SHA-256 is `0f90bb7f89d5074ccd77eb4c28674cfb71d4f2e2cf3eb022ee228b094caf7f8e`. The current build fails at `src/features/users/grid/editor-types.ts:2` because the package removed `EditorRegistry`. Use the current tarball, lock integrity, and installed package guides as one artifact. Preserve the existing lockfile and tarball changes and AG Grid/locale peers at the recorded `36.3.0` baseline.

- **Retained invalid drafts.** Use `editing: { retainInvalidDrafts: true }` with effective `block`. A rejected draft stays open for correction and the attempt settles so Save can release its busy state.
- **Mounted Discard.** Preserve sort, filters, and resized widths while cancelling the editor and reconciling focus and selection. Browser verification covers both view settings and removal of focused draft rows.
- Use public `DataGrid`, `hostRef`, composed `gridProps`, `readOnlyEdit`, the package theme CSS, and `AG_GRID_LOCALE_PT_BR`. Preserve the DS controls, ISO date strings, BRL display, localized salary parser, and local-only form. Salary parse errors reject the editor draft. Inline edits reject blank or whitespace-only names and blank or negative salaries. Bulk edits can publish those values, which fail whole-sheet validation. Zero is valid.

## 1. Migrate editor sessions and toolbar actions together

Files in this and the next three tasks are relative to `src/features/users/` unless otherwise stated.

- [ ] Confirm actual editor params and the helper contract in installed `editor-lifecycle.md` and `api-reference.md`. Change `grid/editor-types.ts` to use required public `SpreadsheetRegisterEditor` and the managed editor params. Derive a real `CellAddress` from the stable domain ID and bound column ID. Use the registration's identity-scoped commands and explicit `unregister()` as described by the helper contract.
- [ ] Migrate `components/editors/role-editor.tsx` and `date-editor.tsx` to `useSpreadsheetEditor` and remove `hooks/use-editor-draft.ts`. Keep `AppSelect` and `AppDatePicker`, including the documented DatePicker raw-draft limitation. Feed the helper the raw control draft and synchronous preparation, returning the stored role enum or ISO date. Own inline and portaled targets, wire focus and composition, and feed final composing text before composition ends. Route popup selection, Enter, and Tab through one completion path, with the final selection captured before completion. Use scoped cancellation for Escape. Confine `api.stopEditing(true)` to authorized helper close/cancel cleanup.
- [ ] In `grid/types.ts` and `hooks/use-user-spreadsheet.ts`, expose `finishEditing(options?: SpreadsheetFinishEditingOptions): Promise<SpreadsheetEditorOutcome>`, `cancelEditing(): void`, and `registerEditorAction(element: HTMLElement, intent: 'complete' | 'cancel'): () => void` from the public binding/controller. Keep the current reveal and synchronize ports. Subscribe to `spreadsheet.editor` with `useSyncExternalStore`. Expose semantic pending changes from the editing snapshot separately from RHF dirtiness. Read the current store at activation where a just-completed draft change could race the React render.
- [ ] Wire actual DS button nodes through `components/users-header.tsx`, `users-footer.tsx`, and `users-page.tsx`. Register Save, Add, and Discard as `complete` to protect the draft through pointer-down. Register Retry as `complete` only if rendered. Discard cancels on activation. Register before pointer blur and dispose the exact registration when the element or intent changes. Follow the guide's disabled-action handling and test disabled pointer presses as well as keyboard activation.
- [ ] In `hooks/use-users-form.ts`, let Save and Add proceed only on `applied` or `unchanged`. Stop on `rejected` and `cancelled` and release busy in `finally` even if the editor remains mounted. Present Portuguese feedback for contract failures and uncertain publication without claiming a clean rejection or offering an automatic retry. Then delete `hooks/use-pending-grid-draft.ts`, host `onInputCapture`, DOM draft reads, and manual Save inference from `cellEditingStopped`. Keep the separate accessibility cleanup for Task 2.
- [ ] Extend `scripts/verify-users-browser.js` with assertions for valid active Save, unchanged active editor plus unrelated dirty rows, no extra Undo step for unchanged edits, rejected/cancelled completion, and pointer and keyboard activation. Cover Role/Date selection, Enter/Tab/Escape, composition, popup focus/shortcuts, disabled actions, and clipping. Under the approved retention policy, test invalid Save/Enter/Tab/click-away retaining the exact raw draft and descriptions, prompt busy release, correction without automatic Save, and Escape preserving accepted RHF edits. Run `npm run build` and the focused browser scenarios before advancing.

## 2. Tie validation and Save to checked values

- [ ] In `hooks/use-users-form.ts`, `hooks/use-user-spreadsheet.ts`, and `utils/validation.ts`, preserve stable `createImmutableDataAdapter` identity and synchronous publication. Resolve changed leaf fields by domain ID, publish RHF updates, advance version, and publish the exact acknowledgment before returning. Use `useWatch` only for the grid projection. Schedule validation outside adapter publication.
- [ ] Capture the cloned inputs consumed by `zodResolver` and map issues to domain row ID and column ID from those inputs. Track both accepted data version and monotonically increasing validation request identity. Only the latest matching result may feed the summary, focus targeting, styling, or metadata. Invalidate in-flight requests on reset and structural changes. Prevent stale RHF resolver completions from becoming the visible error source.
- [ ] Implement `getCellValidation(address: Readonly<CellAddress>): SpreadsheetCellValidation | null` as a synchronous pure lookup returning the captured typed `acceptedValue` and `message` for applicable visible errors. Replace its identity when results or error visibility change. Apply the same current-value test to app styling. Keep touched-only versus Save/show-all visibility and drive `components/users-error-summary.tsx` and first-error focus from the same accepted validation result.
- [ ] On Save, await editor completion and clone the full form snapshot before asynchronous validation. Check that the captured version and validation request are still current before updating saved baseline and RHF defaults. Validation failure retains the baseline and reveals/focuses the first applicable error. Do not run whole-sheet validation following a rejected or cancelled editor attempt. A concurrent accepted edit during validation must leave the newer form dirty and the baseline unchanged.
- [ ] Use the default renderer's validation attachment, or explicitly mount `SpreadsheetCellValidationAttachment` with public params for any retained full custom renderer. For Role/Date, compose `getInputValidationProps()` and `validationDescriptions` with local errors and public `useGridCellEditor` validation callbacks. A corrected draft must pass despite an older accepted error. Return the real input as tooltip anchor and a separate wrapper as styling target. Preserve independent DS summary IDs. Delete `syncCellAccessibility`, its document queries, WeakSet, observer, forced refreshes, and timers.
- [ ] Exercise stale callbacks with a controlled deferred resolver, including out-of-order requests at the same version and A → B → A across versions. Cover an accepted error followed by a valid correction, distinct local draft errors, Save validation racing an edit, virtualized remounts, and two grids on one page. Update browser assertions to resolve every `aria-describedby` token and inspect message applicability instead of matching old generated IDs. Check touched-only and show-all behavior and first-error reveal.

## 3. Migrate row structure and Discard

- [ ] In `hooks/use-users-form.ts`, add `useFieldArray` for `users` with `shouldUnregister: false`. After editor completion succeeds, append the complete `createUserDraft()` with a fresh domain ID and `{ shouldFocus: false }`. Keep RHF-generated field keys out of adapter and grid identity. Clear the acknowledgment, advance version, synchronize, then let `revealNewRow(rowId)` clear sort/filter and focus the new name cell once the model includes it. [React Hook Form field-array reference](https://react-hook-form.com/docs/usefieldarray)
- [ ] Implement Discard as cancel, clone and reset to the saved baseline, invalidate validation, clear acknowledgment, advance version, and call `controller.synchronize()` even for equal restored values. Check Undo and Redo after Add and after Discard, including equal-value reset with existing history.
- [ ] Exercise the mounted candidate before deleting `gridInstanceKey` from `hooks/use-users-form.ts` and `components/users-page.tsx`. Use public model updates to clear stale reveal/focus requests, reconcile Spreadsheet selection with restored topology, and clear or restore grid focus by domain ID after projection. Test that an active editor and popup close, an unsaved added row disappears, and a focus or range referencing that removed row cannot act on another row. Under the approved policy, verify sort, filter, and width persistence before removing the key.
- [ ] Assert Add completes a valid draft before appending, aborts on rejection/cancellation, and preserves uniqueness and new-name focus when the initial grid is sorted and filtered. Assert Discard restores the last successful Save, including row membership and clean current validation.

## 4. Verify the standard editor and empty-cell rendering before deletion

- [ ] In `grid/user-columns.tsx`, try `SpreadsheetTextEditor` for Nome while retaining the wrapper source. Verify typing a printable key in filled and empty cells yields that character once. Check F2 and double-click preserve the initial value, Escape restores it, and Enter/Tab, modified keys, and IME route correctly. Delete `components/editors/first-key-text-editor.tsx` only after these checks pass.
- [ ] In `components/user-cell-content.tsx` and `users.css`, try rendering without the minimum-height/content workaround. Check the fill handle is inside the resized row for empty string, null, empty fragment, and custom-empty content in the updated package. Check copy, fill, and stored data for artificial content. Remove the workaround only after parity is proven. Preserve app-owned focus, density, selection, layout, and applicable error styling.

## 5. Run the complete verification and update documentation

- [ ] Run `npm run lint`, `npm test`, `npm run build`, and `git diff --check`. Check production source with `rg -n 'EditorRegistry|useEditorDraft|usePendingGridDraft|onInputCapture|readActiveEditorValue|cellEditingStopped|syncCellAccessibility' src/features/users`. Expect no obsolete integration matches.
- [ ] Start `npm run dev -- --host 127.0.0.1 --port 5187 --strictPort`. Run `playwright-cli -s=users-migration open http://127.0.0.1:5187/` and `playwright-cli -s=users-migration run-code --filename=scripts/verify-users-browser.js`. Require the browser PASS marker and preserve evidence for any additional fixtures or manual IME checks. Verify malformed, negative, null, zero, and BRL salary cases, partial paste/fill, narrow viewport, design-system focus and popup styling, and session-only persistence. Record any failed parity check next to the associated removal decision.
- [ ] Update `README.md` and the affected `context/*.md` references to match the verified lifecycle, validation, and reset behavior. Keep the review and migration spec as historical inputs. Report actual command results and installed-artifact identity with the implementation.

## Review focus

- Unchanged editor completion can save unrelated form changes without creating an extra history command.
- Rejected drafts can remain mounted while Save settles and the toolbar becomes usable.
- Validation request identity and data version both matter when typed values repeat.
- Discard is an external replacement even when accepted values compare equal.
- Empty-cell and first-key assertions must pass against the candidate configuration before deleting their fallback code.
