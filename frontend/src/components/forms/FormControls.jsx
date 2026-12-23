export function FormError({ id, message }) {
  if (!message) return null;
  return (
    <span id={id} className="organisation-field-error" role="alert">
      {message}
    </span>
  );
}

export function FormField({ id, label, required = false, helper, error, wide = false, children }) {
  return (
    <div className={`organisation-form-field ${wide ? "organisation-form-field-wide" : ""}`}>
      {label && (
        <label htmlFor={id}>
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </label>
      )}
      {children}
      {helper && !error && <span id={`${id}-helper`} className="form-helper">{helper}</span>}
      <FormError id={`${id}-error`} message={error} />
    </div>
  );
}

export function TextInput({ id, error, helper, className = "", ...props }) {
  const describedBy = error ? `${id}-error` : (helper ? `${id}-helper` : undefined);
  return (
    <input
      id={id}
      className={`organisation-control ${className}`.trim()}
      aria-invalid={Boolean(error) || undefined}
      aria-describedby={describedBy}
      {...props}
    />
  );
}

export function SelectInput({ id, options = [], error, helper, className = "", children, ...props }) {
  const describedBy = error ? `${id}-error` : (helper ? `${id}-helper` : undefined);
  return (
    <select
      id={id}
      className={`organisation-control ${className}`.trim()}
      aria-invalid={Boolean(error) || undefined}
      aria-describedby={describedBy}
      {...props}
    >
      {children || options.map((opt) => (
        <option key={opt.value} value={opt.value} disabled={opt.disabled}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export function Checkbox({ id, label, checked, onChange, disabled = false }) {
  return (
    <label htmlFor={id} className="checkbox-inline">
      <input
        id={id}
        type="checkbox"
        checked={Boolean(checked)}
        onChange={onChange}
        disabled={disabled}
      />
      <span>{label}</span>
    </label>
  );
}

export function RadioGroup({ name, legend, options = [], value, onChange, disabled = false }) {
  return (
    <fieldset className="radio-group" disabled={disabled}>
      {legend && <legend className="radio-group-legend">{legend}</legend>}
      <div className="radio-group-options">
        {options.map((opt) => (
          <label key={opt.value} className="checkbox-inline">
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={value === opt.value}
              onChange={() => onChange?.(opt.value)}
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function FileUpload({
  id,
  label = "Choose a file",
  accept,
  multiple = false,
  disabled = false,
  hint,
  onFilesSelected,
}) {
  return (
    <div className="file-upload-field">
      <label htmlFor={id} className="button button-secondary button-small">
        {label}
      </label>
      <input
        id={id}
        type="file"
        className="visually-hidden"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          if (files.length && onFilesSelected) onFilesSelected(multiple ? files : files[0]);
        }}
      />
      {hint && <span className="form-helper">{hint}</span>}
    </div>
  );
}
