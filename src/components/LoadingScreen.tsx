export default function LoadingScreen({ message = 'Preparing your calendar…' }: { message?: string }) {
  return (
    <div className="min-h-screen bg-[var(--paper)] paper-grain flex items-center justify-center">
      <div className="text-center">
        <div className="mx-auto mb-5 flex w-fit gap-1.5" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <div
              key={i}
              className="loader-week h-3 w-3 rounded-[2px]"
              style={{ animationDelay: `${i * 0.12}s`, background: 'var(--week-future)' }}
            />
          ))}
        </div>
        <p className="text-sm tracking-wide text-[var(--muted)]">{message}</p>
        {/* Shown by CSS after a delay and clicked through reloadScript, because
            this has to work when the app's own scripts did not load. */}
        <div className="loading-help mt-6">
          <p className="mb-3 text-sm text-[var(--muted)]">This is taking longer than usual.</p>
          <button
            type="button"
            data-reload
            className="px-4 py-2.5 rounded-md bg-[var(--ink)] text-[var(--paper)] text-sm font-medium"
          >
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}
