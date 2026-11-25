interface LogoProps {
  className?: string
  height?: number | string
}

export default function Logo({ className = "h-9 w-auto", height = 36 }: LogoProps) {
  return (
    <img 
      src="/logo.svg" 
      alt="EngliPro Logo" 
      height={height}
      className={className} 
    />
  )
}
