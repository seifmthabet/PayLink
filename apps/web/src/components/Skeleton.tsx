import './Skeleton.css'

interface SkeletonProps {
  width?: string
  height?: string
  radius?: 'sm' | 'md' | 'lg' | 'full'
  className?: string
}

export function Skeleton({
  width = '100%',
  height = '16px',
  radius = 'sm',
  className,
}: SkeletonProps) {
  return (
    <span
      className={['skeleton', `skeleton--${radius}`, className]
        .filter(Boolean)
        .join(' ')}
      style={{ width, height }}
      aria-hidden="true"
    />
  )
}

export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton-card" aria-hidden="true">
      <Skeleton width="38%" height="14px" />
      <Skeleton width="64%" height="28px" radius="md" />
      {rows > 2 ? <Skeleton width="52%" height="14px" /> : null}
    </div>
  )
}
