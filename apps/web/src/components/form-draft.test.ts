import { describe, expect, it } from "vitest";
import { changedFields, type DraftControl, restoreFields } from "./form-draft";

const text = (
  name: string,
  value: string,
  defaultValue = "",
): DraftControl => ({
  name,
  type: "textarea",
  disabled: false,
  value,
  defaultValue,
});

const choice = (
  type: "radio" | "checkbox",
  name: string,
  value: string,
  checked: boolean,
  defaultChecked = false,
): DraftControl => ({
  name,
  type,
  disabled: false,
  value,
  checked,
  defaultChecked,
});

describe("form drafts", () => {
  it("keeps only what the user changed from what the page gave", () => {
    expect(
      changedFields([
        text("description", "Skrapt i lakken"),
        text("title", "Stige", "Stige"),
        choice("radio", "score.condition", "2", true),
        choice("radio", "score.condition", "4", false, true),
        choice("checkbox", "accepted", "on", false),
      ]),
    ).toEqual({
      "form:description": "Skrapt i lakken",
      "form:title": undefined,
      "form:score.condition=2": true,
      "form:score.condition=4": false,
      "form:accepted=on": undefined,
    });
  });

  it("leaves out what the user did not type: hidden, files, secrets, disabled", () => {
    expect(
      changedFields([
        { name: "objectId", type: "hidden", disabled: false, value: "x" },
        { name: "photo", type: "file", disabled: false, value: "C:\\a.jpg" },
        { name: "code", type: "password", disabled: false, value: "123" },
        { ...text("note", "Hei"), disabled: true },
        text("", "uten navn"),
      ]),
    ).toEqual({});
  });

  it("tells fields of the same name apart, and a select by its default", () => {
    const select: DraftControl = {
      name: "severity",
      type: "select-one",
      disabled: false,
      value: "high",
      options: [
        { value: "low", defaultSelected: false },
        { value: "medium", defaultSelected: true },
        { value: "high", defaultSelected: false },
      ],
    };
    expect(
      changedFields([text("line", "a"), text("line", ""), select]),
    ).toEqual({
      "form:line": "a",
      "form:line#1": undefined,
      "form:severity": "high",
    });
  });

  it("puts the kept fields back, and says whether there were any", () => {
    const description = text("description", "");
    const low = choice("radio", "score", "1", false);
    const high = choice("radio", "score", "5", true, true);
    const controls = [description, low, high];

    expect(restoreFields(controls, {})).toBe(false);
    expect(
      restoreFields(controls, {
        "form:description": "Skrapt i lakken",
        "form:score=1": true,
        "form:score=5": false,
        // Not this form's, or not what the field holds: left alone.
        "form:other": "x",
        "form:description#1": 3,
      }),
    ).toBe(true);
    expect(description.value).toBe("Skrapt i lakken");
    expect(low.checked).toBe(true);
    expect(high.checked).toBe(false);
  });
});
