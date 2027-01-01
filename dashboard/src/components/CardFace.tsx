import bca from 'idn-finlogos/icons/bca.svg'
import jago from 'idn-finlogos/icons/bank-jago.svg'
import blu from 'idn-finlogos/icons/blu-bca.svg'
import mandiri from 'idn-finlogos/icons/mandiri.svg'
import bri from 'idn-finlogos/icons/bri.svg'
import bni from 'idn-finlogos/icons/bni.svg'
import cimb from 'idn-finlogos/icons/cimb-niaga.svg'
import ovo from 'idn-finlogos/icons/ovo.svg'
import dana from 'idn-finlogos/icons/dana.svg'
import gopay from 'idn-finlogos/icons/gopay.svg'
import shopeepay from 'idn-finlogos/icons/shopeepay.svg'
import visa from 'idn-finlogos/icons/visa.svg'
import mastercard from 'idn-finlogos/icons/mastercard.svg'
import gpn from 'idn-finlogos/icons/gpn.svg'
import { RupiahText } from './RupiahText'

export const issuers = { bca, jago, blu, mandiri, bri, bni, cimb, gopay, ovo, dana, shopeepay }
export const networks = { visa, mastercard, gpn }
const issuerColors = {
  jago: 'bg-card-jago', blu: 'bg-card-blu',
  bca: 'bg-card-bca', bri: 'bg-card-bri', bni: 'bg-card-bni',
  mandiri: 'bg-card-mandiri', cimb: 'bg-card-cimb', gopay: 'bg-card-gopay',
  ovo: 'bg-card-ovo', dana: 'bg-card-dana', shopeepay: 'bg-card-shopeepay'
}
export const colors = {
  slate: 'bg-brand-slate text-brand-cream',
  sage: 'bg-brand-sage text-brand-slate',
  peach: 'bg-brand-peach text-brand-slate',
  cloud: 'bg-brand-cream text-brand-slate'
}

export interface WalletCard {
  account_name: string
  account_type?: string
  card_style?: string
  total_outstanding?: number
}

export function cardColor(style?: string, position = 0) {
  const [color, issuer] = (style ?? '').split(':')
  if (color === 'auto') {
    const surface = Object.hasOwn(issuerColors, issuer) ? issuerColors[issuer as keyof typeof issuerColors] : 'bg-brand-slate'
    return `${surface} ${issuer === 'jago' ? 'text-brand-slate' : 'text-brand-cream'}`
  }
  return color && Object.hasOwn(colors, color)
    ? colors[color as keyof typeof colors]
    : Object.values(colors)[position % 4]
}

export function CardFace({ card }: { card: WalletCard }) {
  const [color, issuer, network, contactless] = (card.card_style ?? '').split(':')
  const gold = color === 'auto' && issuer === 'jago'
  const lightLogo = (color === 'auto' && !gold) || color === 'slate' ? 'brightness-0 invert' : ''
  const issuerFilter = gold ? 'brightness-0' : lightLogo
  const logo = Object.hasOwn(issuers, issuer) && issuers[issuer as keyof typeof issuers]
  const mark = Object.hasOwn(networks, network) && networks[network as keyof typeof networks]
  const kind = card.account_type === 'ewallet' ? 'E-wallet' : card.account_type === 'bank' ? 'Debit' : 'Kredit'
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none absolute -right-1/4 -bottom-44 h-72 w-full -rotate-12 rounded-[50%] bg-current/10" />
      <div className="relative flex h-full flex-col justify-between px-4 pb-4">
        <div className="flex h-12 items-center gap-2">
          {logo && <img alt={issuer} src={logo} className={`h-6 w-16 shrink-0 object-contain object-left ${issuerFilter}`} />}
          <span className="min-w-0 flex-1 truncate font-heading text-sm font-semibold">{card.account_name}</span>
          {contactless === 'on' && (
            <span role="img" aria-label="Nirsentuh" className="relative flex h-6 w-5 shrink-0 items-center">
              {[8, 13, 18, 23].map(size => (
                <span key={size} className="absolute rounded-full border-2 border-transparent border-r-current"
                  style={{ width: size, height: size, left: -size / 5 }} />
              ))}
            </span>
          )}
        </div>
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-xs">{card.total_outstanding === undefined ? kind : 'Total utang'}</p>
            {card.total_outstanding !== undefined && <RupiahText className="[button&]:relative [button&]:z-10 text-base font-semibold" amount={card.total_outstanding} />}
          </div>
          {mark ? <img alt={network} src={mark} className={`h-7 w-14 object-contain object-right ${network === 'mastercard' ? '' : lightLogo}`} /> : card.total_outstanding !== undefined && <span className="text-xs">Kartu kredit</span>}
        </div>
      </div>
    </>
  )
}
