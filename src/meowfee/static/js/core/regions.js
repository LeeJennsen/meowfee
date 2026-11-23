// core/regions — countries (ISO 3166 codes) and their names. A leaf module: it imports nothing,
// so anything can use it (news, settings) without pulling in a screen or making an import cycle.
// Names come from the browser in your language.
export const REGIONS = "AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW".split(" ");
let regionNames = null;
export function regionName(code) {
  if (!code) return "";
  try { regionNames ||= new Intl.DisplayNames([document.documentElement.lang || "en"], { type: "region" }); return regionNames.of(code) || code; } catch { return code; }
}
