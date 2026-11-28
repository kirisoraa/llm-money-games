/**
 * The error text of one form field. It keeps its words and gets a heavy rule, not a colour (see setup.css). A field points
 * to its error and help text with aria-describedby, so a screen reader reads them with the field.
 */

/** The ids that a field describes itself with, joined for aria-describedby. Empty parts are left out. */
export function describedBy(...ids: (string | false | null | undefined)[]): string | undefined {
  const present = ids.filter((id): id is string => typeof id === "string" && id !== "");
  return present.length === 0 ? undefined : present.join(" ");
}

interface FieldErrorProps {
  id: string;
  message: string | undefined;
}

/** The error of a field, or nothing when the field has none. */
export function FieldError({ id, message }: FieldErrorProps) {
  if (message === undefined) {
    return null;
  }
  return (
    <p id={id} className="field-error">
      {message}
    </p>
  );
}
