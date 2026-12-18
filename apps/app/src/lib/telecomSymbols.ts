import type { SymbolMetadata } from './symbols'

/**
 * Data & Telecom symbols: plan-only outlets (UTP/RJ45, coax/TV and a generic empty box). They are not electrical: no
 * endpoint, circuit, one-wire symbol or panel module (`getEndpointTypeFromSymbol` returns null), and
 * the situation plan stores them as `telecom.outlet` elements (`lib/projectV2/telecomOutlets.ts`).
 * The editor draws the shared box and writes the code (RJ45, TV or an own text) on top.
 */
export const telecomSymbols: SymbolMetadata[] = [
  {
    id: 'data_outlet_utp',
    name: 'Data outlet (UTP / RJ45)',
    nameNL: 'Datapunt (UTP / RJ45)',
    nameFR: 'Prise réseau (RJ45)',
    category: 'telecom',
    scope: 'situatieplan',
    svgPath: '/symbols/telecom/data_outlet.svg',
    iconSvgPath: '/symbols/telecom/data_outlet_utp_icon.svg',
    tags: ['utp', 'rj45', 'rj-45', 'rj 45', 'data', 'data outlet', 'network', 'network outlet', 'ethernet', 'lan', 'internet', 'cat5', 'cat5e', 'cat6', 'cat6a', 'cat7', 'datapunt', 'data-aansluiting', 'netwerkaansluiting', 'netwerkpunt', 'netwerk', 'internetaansluiting', 'prise réseau', 'prise rj45', 'prise informatique', 'prise ethernet', 'réseau', 'netzwerkdose', 'datendose', 'lan-dose', 'netzwerkanschluss', 'gniazdo rj45', 'gniazdo sieciowe', 'gniazdo internetowe', 'priză de date', 'priză rețea', 'priză internet'],
  },
  {
    id: 'data_outlet_coax',
    name: 'Coax outlet (TV)',
    nameNL: 'Coaxaansluiting (TV)',
    nameFR: 'Prise coaxiale (TV)',
    category: 'telecom',
    scope: 'situatieplan',
    svgPath: '/symbols/telecom/data_outlet.svg',
    iconSvgPath: '/symbols/telecom/data_outlet_coax_icon.svg',
    tags: ['coax', 'coaxial', 'coax outlet', 'tv', 'tv outlet', 'antenna', 'aerial', 'satellite', 'sat', 'cable tv', 'catv', 'f connector', 'coaxaansluiting', 'coax-aansluiting', 'tv-aansluiting', 'tv-punt', 'antenne', 'antenne-aansluiting', 'kabel-tv', 'schotel', 'prise tv', 'prise coaxiale', 'prise d\'antenne', 'prise antenne', 'antennendose', 'tv-dose', 'koaxialdose', 'sat-dose', 'gniazdo antenowe', 'gniazdo tv', 'gniazdo koncentryczne', 'priză tv', 'priză coaxială', 'priză antenă'],
  },
  {
    id: 'data_outlet_generic',
    name: 'Data & telecom outlet',
    nameNL: 'Data- en telecompunt',
    nameFR: 'Prise données et télécom',
    category: 'telecom',
    scope: 'situatieplan',
    svgPath: '/symbols/telecom/data_outlet.svg',
    iconSvgPath: '/symbols/telecom/data_outlet_generic_icon.svg',
    tags: ['telecom', 'telecom outlet', 'telecommunication outlet', 'communication outlet', 'wall outlet', 'connection point', 'outlet box', 'empty outlet', 'generic outlet', 'telecompunt', 'communicatiepunt', 'aansluitpunt', 'wandaansluiting', 'wandcontactdoos data', 'prise de communication', 'prise télécom', 'prise telecom', 'point de raccordement', 'anschlussdose', 'telekommunikationsdose', 'kommunikationsdose', 'gniazdo telekomunikacyjne', 'gniazdo teleinformatyczne', 'punkt przyłączeniowy', 'priză telecom', 'priză de comunicații', 'punct de conexiune'],
  },
]
