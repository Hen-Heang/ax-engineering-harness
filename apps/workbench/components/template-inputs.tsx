// Rendered only inside client components (the composers and the library), which are the client boundary.
import { useId } from 'react';
import { TextArea } from '@/components/fields';
import { inputLabel } from '@/lib/template-filter';

/*
 * One field per `{{input.*}}` blank in the chosen template. Values are kept by blank
 * name, so switching to another template that uses the same blank keeps what was
 * typed. A blank left empty blocks sending: the prompt would otherwise go out with
 * `{{input.name}}` still in it.
 */

export type InputValues = Record<string, string>;

export function TemplateInputs({
  names,
  values,
  onChange,
  missing = [],
}: {
  names: readonly string[];
  values: InputValues;
  onChange: (values: InputValues) => void;
  /** Missing values as the renderer reports them, `input.file` and so on. */
  missing?: readonly string[];
}) {
  const base = useId();
  if (names.length === 0) return null;
  return (
    <fieldset className="grid gap-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Fill in the blanks</legend>
      {names.map(name => {
        const id = `${base}-${name}`;
        const empty = missing.includes(`input.${name}`);
        return (
          <div key={name} className="grid gap-1">
            <label htmlFor={id} className="text-sm font-medium first-letter:uppercase">{inputLabel(name)}</label>
            <TextArea
              id={id}
              value={values[name] ?? ''}
              onChange={event => onChange({ ...values, [name]: event.target.value })}
              aria-describedby={`${id}-hint`}
              aria-invalid={empty || undefined}
              rows={1}
              className="min-h-9 font-mono text-xs field-sizing-content"
            />
            <span id={`${id}-hint`} className="font-mono text-[11px] text-muted-foreground">
              {`{{input.${name}}}`}{empty ? ' · required before sending' : ''}
            </span>
          </div>
        );
      })}
    </fieldset>
  );
}
