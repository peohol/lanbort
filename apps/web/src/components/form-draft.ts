import type { DraftFields } from "./drafts";

/**
 * What a draft needs of a form control; an input, a text area or a select
 * has it all. The value the page gave it is its default.
 */
export interface DraftControl {
  readonly name: string;
  readonly type: string;
  readonly disabled: boolean;
  value: string;
  checked?: boolean;
  readonly defaultValue?: string;
  readonly defaultChecked?: boolean;
  readonly options?: ArrayLike<{
    readonly value: string;
    readonly defaultSelected: boolean;
  }>;
}

/**
 * Controls whose value the user did not give: what the page decided, a
 * file that cannot be kept, a secret, or a button.
 */
const notTyped = new Set([
  "hidden",
  "file",
  "password",
  "submit",
  "button",
  "reset",
  "image",
  "select-multiple",
]);

const choosable = (control: DraftControl) =>
  control.type === "checkbox" || control.type === "radio";

/** The value a control had from the page. */
function defaultOf(control: DraftControl): string | boolean {
  if (choosable(control)) return control.defaultChecked ?? false;
  if (control.options) {
    const options = Array.from(control.options);

    return (
      (options.find((option) => option.defaultSelected) ?? options[0])?.value ??
      ""
    );
  }
  return control.defaultValue ?? "";
}

const valueOf = (control: DraftControl): string | boolean =>
  choosable(control) ? (control.checked ?? false) : control.value;

/**
 * Each control the user fills in, by a name that finds it again: its name,
 * with the value of a choice among several of the same name, or its place
 * among other fields of the same name.
 */
function named(controls: Iterable<DraftControl>) {
  const seen = new Map<string, number>();
  const result: [string, DraftControl][] = [];

  for (const control of controls) {
    if (!control.name || control.disabled || notTyped.has(control.type)) {
      continue;
    }
    if (choosable(control)) {
      result.push([`${control.name}=${control.value}`, control]);
      continue;
    }
    const count = seen.get(control.name) ?? 0;
    seen.set(control.name, count + 1);
    result.push([count ? `${control.name}#${count}` : control.name, control]);
  }

  return result;
}

/** Kept apart from the fields a form keeps itself (`useDraftState`). */
const fieldOf = (name: string) => `form:${name}`;

/**
 * The form's fields as a draft keeps them: each one the user changed from
 * what the page gave, and `undefined` for one back as it was, so an
 * unchanged field always shows what holds now.
 */
export function changedFields(controls: Iterable<DraftControl>): DraftFields {
  return Object.fromEntries(
    named(controls).map(([name, control]) => {
      const value = valueOf(control);

      return [fieldOf(name), value === defaultOf(control) ? undefined : value];
    }),
  );
}

/** Puts a draft's fields back in the form; true if any was put back. */
export function restoreFields(
  controls: Iterable<DraftControl>,
  fields: DraftFields,
): boolean {
  let restored = false;

  for (const [name, control] of named(controls)) {
    const value = fields[fieldOf(name)];

    if (choosable(control) && typeof value === "boolean") {
      control.checked = value;
      restored = true;
    } else if (!choosable(control) && typeof value === "string") {
      control.value = value;
      restored = true;
    }
  }

  return restored;
}
