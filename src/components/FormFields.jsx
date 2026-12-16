import { AnimatePresence, motion } from "motion/react";

const baseClasses =
  "w-full rounded-lg border bg-white px-4 py-3 text-forest-900 placeholder-forest-800/45 transition-colors focus:outline-none focus:ring-2 focus:ring-gold-500/70 disabled:opacity-60";

const borderFor = (error) =>
  error ? "border-clay-600" : "border-forest-800/25 focus:border-forest-800";

function FieldError({ id, error }) {
  return (
    <AnimatePresence>
      {error && (
        <motion.p
          id={id}
          role="alert"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="mt-1.5 text-sm font-medium text-clay-700"
        >
          {error}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

function Label({ htmlFor, label, required }) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-semibold text-forest-800"
    >
      {label}
      {required && (
        <span className="ml-0.5 text-clay-700" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
}

/** Text input / textarea with label, required marker and accessible error text. */
export function Field({
  label,
  name,
  idPrefix = "",
  as = "input",
  error,
  hint,
  required,
  className = "",
  ...props
}) {
  const id = idPrefix ? `${idPrefix}-${name}` : name;
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null]
    .filter(Boolean)
    .join(" ");
  const Comp = as;
  return (
    <div className={className}>
      <Label htmlFor={id} label={label} required={required} />
      <Comp
        id={id}
        name={name}
        required={required}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`${baseClasses} ${borderFor(error)}`}
        {...props}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-forest-700/80">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

export function SelectField({
  label,
  name,
  idPrefix = "",
  value,
  onChange,
  error,
  required,
  options,
  hint,
  placeholder = "Select an experience...",
  allowEmpty = false,
  className = "",
  ...props
}) {
  const id = idPrefix ? `${idPrefix}-${name}` : name;
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={className}>
      <Label htmlFor={id} label={label} required={required} />
      <select
        id={id}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`${baseClasses} ${borderFor(error)}`}
        {...props}
      >
        <option value="" disabled={!allowEmpty}>
          {placeholder}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-white text-forest-900">
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-forest-700/80">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

/** Hidden honeypot: real visitors never see or fill it; bots usually do. */
export function Honeypot({ value, onChange }) {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label>
        Leave this field empty
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={value}
          onChange={onChange}
        />
      </label>
    </div>
  );
}
