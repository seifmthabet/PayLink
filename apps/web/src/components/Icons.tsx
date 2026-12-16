import type { SVGProps } from 'react'

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number
}

function SvgIcon({
  size = 16,
  children,
  className,
  ...rest
}: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  )
}

export function WalletIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="2.5" y="4.5" width="15" height="11" rx="2.5" />
      <path d="M2.5 8.5h15" />
      <circle cx="14" cy="12" r="1" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function PayIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5 3.5h10a1.5 1.5 0 0 1 1.5 1.5v11.5l-2.5-1.5-2 1.5-2-1.5-2 1.5-2.5-1.5V5A1.5 1.5 0 0 1 5 3.5Z" />
      <path d="M7.5 8h5M7.5 11h3.5" />
    </SvgIcon>
  )
}

export function PaymentsIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6h12M4 10h12M4 14h8" />
    </SvgIcon>
  )
}

export function SupportIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <circle cx="10" cy="10" r="3" />
      <path d="m4.7 4.7 3.1 3.1M12.2 12.2l3.1 3.1M15.3 4.7l-3.1 3.1M7.8 12.2l-3.1 3.1" />
    </SvgIcon>
  )
}

export function AdminIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6h7M15 6h1M4 10h3M11 10h5M4 14h9M17 14h-1" />
      <circle cx="13" cy="6" r="1.75" />
      <circle cx="9" cy="10" r="1.75" />
      <circle cx="14.5" cy="14" r="1.75" />
    </SvgIcon>
  )
}

export function DesignIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3" y="3" width="6" height="6" rx="1.5" />
      <rect x="11" y="3" width="6" height="6" rx="1.5" />
      <rect x="3" y="11" width="6" height="6" rx="1.5" />
      <circle cx="14" cy="14" r="3" />
    </SvgIcon>
  )
}

export function CheckCircleIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="m6.75 10.25 2.25 2.25 4.5-5" />
    </SvgIcon>
  )
}

export function XCircleIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="m7.5 7.5 5 5M12.5 7.5l-5 5" />
    </SvgIcon>
  )
}

export function AlertTriangleIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M10 3.2 17.5 16.2a1 1 0 0 1-.87 1.5H3.37a1 1 0 0 1-.87-1.5L10 3.2Z" />
      <path d="M10 8v4" />
      <circle cx="10" cy="14.5" r="0.75" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function ClockIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 6v4l2.75 1.75" />
    </SvgIcon>
  )
}

export function UnknownCircleIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M7.75 7.75a2.25 2.25 0 1 1 3.4 1.94c-.7.42-1.15.93-1.15 1.81" />
      <circle cx="10" cy="14.5" r="0.75" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function InfoCircleIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9.25v4.25" />
      <circle cx="10" cy="6.5" r="0.75" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function SearchIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.2 13.2 3.8 3.8" />
    </SvgIcon>
  )
}

export function CopyIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
      <path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v6.5A1.5 1.5 0 0 0 5 13h2" />
    </SvgIcon>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m4.5 10.5 3.75 3.75 7.25-8" />
    </SvgIcon>
  )
}

export function PlusIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M10 4.5v11M4.5 10h11" />
    </SvgIcon>
  )
}

export function ArrowUpRightIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 14 14 6M7.5 6H14v6.5" />
    </SvgIcon>
  )
}

export function ArrowDownLeftIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M14 6 6 14M12.5 14H6V7.5" />
    </SvgIcon>
  )
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m7.5 5 5 5-5 5" />
    </SvgIcon>
  )
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m5 7.5 5 5 5-5" />
    </SvgIcon>
  )
}

export function LogoutIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 4H5a1.5 1.5 0 0 0-1.5 1.5v9A1.5 1.5 0 0 0 5 16h3.5" />
      <path d="M12.5 13.5 16 10l-3.5-3.5M7 10h9" />
    </SvgIcon>
  )
}

export function MenuIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
    </SvgIcon>
  )
}

export function CloseIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />
    </SvgIcon>
  )
}

export function ShieldIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M10 2.75 16.5 5.5v4.75c0 4.05-2.75 6.85-6.5 7.75-3.75-.9-6.5-3.7-6.5-7.75V5.5L10 2.75Z" />
      <path d="m7.5 10.25 1.75 1.75 3.5-3.75" />
    </SvgIcon>
  )
}

export function RefundsIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 8.5A6.25 6.25 0 1 1 5.6 14.4" />
      <path d="M4.5 4.5v4h4" />
    </SvgIcon>
  )
}

export function NotificationsIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 8.5a4 4 0 1 1 8 0c0 3.25 1.5 4.75 1.5 4.75H4.5S6 11.75 6 8.5Z" />
      <path d="M8.5 16a1.75 1.75 0 0 0 3 0" />
    </SvgIcon>
  )
}

export function CustomersIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="8" cy="7" r="3" />
      <path d="M2.5 16c0-2.75 2.4-4.5 5.5-4.5s5.5 1.75 5.5 4.5" />
      <circle cx="14.5" cy="7.5" r="2" />
      <path d="M14.5 11.5c1.75 0 3 .95 3 2.75" />
    </SvgIcon>
  )
}
