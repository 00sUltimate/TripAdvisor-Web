import { forwardRef, useId } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  loading?: boolean
}

export function Spinner({ label = '처리 중' }: { label?: string }) {
  return <span className="ui-spinner" role="status" aria-label={label} />
}

export function Button({ variant = 'primary', loading = false, disabled, children, className = '', ...props }: ButtonProps) {
  return (
    <button className={`ui-button ui-button--${variant} ${className}`} disabled={disabled || loading} aria-busy={loading} {...props}>
      {loading && <Spinner />}
      <span>{children}</span>
    </button>
  )
}

function describedBy(own: string | undefined, id: string, error?: string, hint?: string) {
  return [own, error || hint ? id : undefined].filter(Boolean).join(' ') || undefined
}

// error 와 hint 를 모두 보여 주고 하나의 description 요소로 입력에 연결한다.
function FieldMessages({ id, error, hint }: { id: string; error?: string; hint?: string }) {
  if (!error && !hint) return null
  return (
    <div id={id}>
      {error && <p className="ui-field-error">{error}</p>}
      {hint && <p className="ui-field-hint">{hint}</p>}
    </div>
  )
}

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  error?: string
  hint?: string
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField({ label, error, hint, id, className = '', ...props }, ref) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const descriptionId = `${inputId}-description`
  return (
    <div className={`ui-field ${className}`}>
      <label htmlFor={inputId}>{label}</label>
      <input {...props} ref={ref} id={inputId} aria-invalid={props['aria-invalid'] ?? Boolean(error)} aria-describedby={describedBy(props['aria-describedby'], descriptionId, error, hint)} />
      <FieldMessages id={descriptionId} error={error} hint={hint} />
    </div>
  )
})

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  error?: string
  hint?: string
  children: ReactNode
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ label, error, hint, id, children, className = '', ...props }, ref) {
  const generatedId = useId()
  const selectId = id ?? generatedId
  const descriptionId = `${selectId}-description`
  return (
    <div className={`ui-field ui-select ${className}`}>
      <label htmlFor={selectId}>{label}</label>
      <select {...props} ref={ref} id={selectId} aria-invalid={props['aria-invalid'] ?? Boolean(error)} aria-describedby={describedBy(props['aria-describedby'], descriptionId, error, hint)}>{children}</select>
      <FieldMessages id={descriptionId} error={error} hint={hint} />
    </div>
  )
})
