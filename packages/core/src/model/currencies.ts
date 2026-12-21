// The currencies a Manual price can be in (SPEC §5.7.4).

/**
 * The active ISO 4217 currency codes, sorted. A fixed list: `Intl.supportedValuesOf` differs between
 * engines and can hold historical codes. It holds RON, which the Store country table doesn't (Steam and
 * GOG charge Romania in EUR).
 */
export const CURRENCIES: readonly string[] =
  `AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWG`.split(
    " ",
  );

/** Whether `value` is a code of `CURRENCIES`. */
export function isKnownCurrency(value: unknown): value is string {
  return typeof value === "string" && CURRENCIES.includes(value);
}

/** The Preferred currencies until the user changes them (§5.7.4) *(default)*. */
export const DEFAULT_PREFERRED_CURRENCIES: readonly string[] = ["EUR", "RON"];

/** The Preferred currencies (§5.7.4): the setting, or the defaults while it is missing. Empty stays empty. */
export function preferredCurrenciesOf(settings: {
  readonly preferredCurrencies?: readonly string[];
}): readonly string[] {
  return settings.preferredCurrencies ?? DEFAULT_PREFERRED_CURRENCIES;
}
