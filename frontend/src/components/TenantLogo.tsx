import { useTenant } from '../hooks/useTenant';
import { esVistaAliado } from '../vista-aliado';

interface TenantLogoProps {
  className?: string;
}

export function TenantLogo({ className = 'h-20 w-auto' }: TenantLogoProps) {
  const tenant = useTenant();
  // En la vista del aliado no va ningún logo (ni ORIONT ni BSL): lo pidió MOK.
  if (esVistaAliado()) return null;
  const src = tenant.logo_url || '/logoBlanco.png';
  const alt = tenant.nombre || 'Logo';

  return <img src={src} alt={alt} className={className} />;
}
