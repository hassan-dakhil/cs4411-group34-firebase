interface ErrorStateProps {
  message: string
  title?: string
}

export function ErrorState({
  message,
  title = 'Something went wrong',
}: ErrorStateProps) {
  return (
    <div className="error-banner" role="alert">
      <strong>{title}</strong>
      <span>{message}</span>
    </div>
  )
}
