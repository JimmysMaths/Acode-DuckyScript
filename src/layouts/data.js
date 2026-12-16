/**
 * Keyboard layouts, written for this plugin (Windows behaviour).
 *
 * Each layout lists what each key types, row by row, on these layers:
 *   base, shift, altgr (right Alt / Ctrl+Alt), shiftAltgr.
 * A space means "nothing on this layer". Rows follow ROWS below:
 *   row 1: `  1 2 3 4 5 6 7 8 9 0 - =      (13 keys)
 *   row 2: q w e r t y u i o p [ ]          (12 keys)
 *   row 3: a s d f g h j k l ; ' #          (12 keys; # = key left of Enter on ISO, \ on US)
 *   row 4: < z x c v b n m , . /            (11 keys; < = extra ISO key left of Z)
 * Key names are US positions; the strings say what that position types.
 *
 * `dead` lists [layer, char] pairs that are dead keys (they wait for the next
 * key and combine with it, e.g. ^ then e → ê).
 */

/** HID usage IDs for each row position. */
export const ROWS = [
	[0x35, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d, 0x2e],
	[0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30],
	[0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0x32],
	[0x64, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38],
];

const US = {
	base: ["`1234567890-=", "qwertyuiop[]", "asdfghjkl;'\\", "\\zxcvbnm,./"],
	shift: ["~!@#$%^&*()_+", "QWERTYUIOP{}", 'ASDFGHJKL:"|', "|ZXCVBNM<>?"],
};

const NORDIC_R4 = { base: "<zxcvbnm,.-", shift: ">ZXCVBNM;:_" };

export const LAYOUTS = [
	{ id: "en-US", name: "English (US)", ...US },
	{
		id: "en-US-intl",
		name: "English (US-International)",
		...US,
		altgr: [" ¡²³¤€¼½¾‘’¥×", "äåé®þüúíóö«»", "áßð     ø¶´¬", "\\æ ©  ñµç ¿"],
		dead: [["base", "`"], ["base", "'"], ["shift", "~"], ["shift", "^"], ["shift", '"']],
	},
	{
		id: "en-GB",
		name: "English (UK)",
		base: ["`1234567890-=", "qwertyuiop[]", "asdfghjkl;'#", "\\zxcvbnm,./"],
		shift: ["¬!\"£$%^&*()_+", "QWERTYUIOP{}", "ASDFGHJKL:@~", "|ZXCVBNM<>?"],
		altgr: ["¦   €        ", "  é   úíó   ", "á           ", "           "],
	},
	{
		id: "de-DE",
		name: "German",
		base: ["^1234567890ß´", "qwertzuiopü+", "asdfghjklöä#", "<yxcvbnm,.-"],
		shift: ["°!\"§$%&/()=?`", "QWERTZUIOPÜ*", "ASDFGHJKLÖÄ'", ">YXCVBNM;:_"],
		altgr: ["  ²³   {[]}\\ ", "@ €        ~", "            ", "|      µ   "],
		dead: [["base", "^"], ["base", "´"], ["shift", "`"]],
	},
	{
		id: "de-CH",
		name: "German (Switzerland)",
		base: ["§1234567890'^", "qwertzuiopü¨", "asdfghjklöä$", "<yxcvbnm,.-"],
		shift: ["°+\"*ç%&/()=?`", "QWERTZUIOPè!", "ASDFGHJKLéà£", ">YXCVBNM;:_"],
		altgr: [" ¦@#°§¬|¢  ´~", "  €       []", "          {}", "\\          "],
		dead: [["base", "^"], ["base", "¨"], ["shift", "`"], ["altgr", "´"], ["altgr", "~"]],
	},
	{
		id: "fr-CH",
		name: "French (Switzerland)",
		base: ["§1234567890'^", "qwertzuiopè¨", "asdfghjkléà$", "<yxcvbnm,.-"],
		shift: ["°+\"*ç%&/()=?`", "QWERTZUIOPü!", "ASDFGHJKLöä£", ">YXCVBNM;:_"],
		altgr: [" ¦@#°§¬|¢  ´~", "  €       []", "          {}", "\\          "],
		dead: [["base", "^"], ["base", "¨"], ["shift", "`"], ["altgr", "´"], ["altgr", "~"]],
	},
	{
		id: "fr-FR",
		name: "French (AZERTY)",
		base: ["²&é\"'(-è_çà)=", "azertyuiop^$", "qsdfghjklmù*", "<wxcvbn,;:!"],
		shift: [" 1234567890°+", "AZERTYUIOP¨£", "QSDFGHJKLM%µ", ">WXCVBN?./§"],
		altgr: ["  ~#{[|`\\^@]}", "  €        ¤", "            ", "           "],
		dead: [["base", "^"], ["shift", "¨"], ["altgr", "~"], ["altgr", "`"]],
	},
	{
		id: "fr-BE",
		name: "French (Belgium)",
		base: ["²&é\"'(§è!çà)-", "azertyuiop^$", "qsdfghjklmùµ", "<wxcvbn,;:="],
		shift: ["³1234567890°_", "AZERTYUIOP¨*", "QSDFGHJKLM%£", ">WXCVBN?./+"],
		altgr: [" |@#  ^  {}  ", "  €       []", "          ´`", "\\         ~"],
		dead: [["base", "^"], ["shift", "¨"], ["altgr", "´"], ["altgr", "`"], ["altgr", "~"]],
	},
	{
		id: "es-ES",
		name: "Spanish",
		base: ["º1234567890'¡", "qwertyuiop`+", "asdfghjklñ´ç", "<zxcvbnm,.-"],
		shift: ["ª!\"·$%&/()=?¿", "QWERTYUIOP^*", "ASDFGHJKLÑ¨Ç", ">ZXCVBNM;:_"],
		altgr: ["\\|@#~€¬      ", "  €       []", "          {}", "           "],
		dead: [["base", "`"], ["shift", "^"], ["base", "´"], ["shift", "¨"], ["altgr", "~"]],
	},
	{
		id: "it-IT",
		name: "Italian",
		base: ["\\1234567890'ì", "qwertyuiopè+", "asdfghjklòàù", "<zxcvbnm,.-"],
		shift: ["|!\"£$%&/()=?^", "QWERTYUIOPé*", "ASDFGHJKLç°§", ">ZXCVBNM;:_"],
		altgr: ["     €       ", "  €       []", "         @# ", "           "],
		shiftAltgr: ["             ", "          {}", "            ", "           "],
	},
	{
		id: "pt-PT",
		name: "Portuguese",
		base: ["\\1234567890'«", "qwertyuiop+´", "asdfghjklçº~", "<zxcvbnm,.-"],
		shift: ["|!\"#$%&/()=?»", "QWERTYUIOP*`", "ASDFGHJKLÇª^", ">ZXCVBNM;:_"],
		altgr: ["  @£§€ {[]}  ", "  €       ¨ ", "            ", "           "],
		dead: [["base", "´"], ["shift", "`"], ["base", "~"], ["shift", "^"], ["altgr", "¨"]],
	},
	{
		id: "pt-BR",
		name: "Portuguese (Brazil ABNT2)",
		base: ["'1234567890-=", "qwertyuiop´[", "asdfghjklç~]", "\\zxcvbnm,.;"],
		shift: ["\"!@#$%¨&*()_+", "QWERTYUIOP`{", "ASDFGHJKLÇ^}", "|ZXCVBNM<>:"],
		altgr: [" ¹²³£¢¬     §", "/?°        ª", "           º", "           "],
		extra: { 0x87: ["/", "?"] },
		dead: [["base", "´"], ["shift", "`"], ["base", "~"], ["shift", "^"], ["shift", "¨"]],
	},
	{
		id: "sv-SE",
		name: "Swedish / Finnish",
		base: ["§1234567890+´", "qwertyuiopå¨", "asdfghjklöä'", NORDIC_R4.base],
		shift: ["½!\"#¤%&/()=?`", "QWERTYUIOPÅ^", "ASDFGHJKLÖÄ*", NORDIC_R4.shift],
		altgr: ["  @£$€ {[]}\\ ", "  €        ~", "            ", "|      µ   "],
		dead: [["base", "´"], ["shift", "`"], ["base", "¨"], ["shift", "^"], ["altgr", "~"]],
	},
	{
		id: "nb-NO",
		name: "Norwegian",
		base: ["|1234567890+\\", "qwertyuiopå¨", "asdfghjkløæ'", NORDIC_R4.base],
		shift: ["§!\"#¤%&/()=?`", "QWERTYUIOPÅ^", "ASDFGHJKLØÆ*", NORDIC_R4.shift],
		altgr: ["  @£$€ {[]} ´", "  €        ~", "            ", "       µ   "],
		dead: [["shift", "`"], ["altgr", "´"], ["base", "¨"], ["shift", "^"], ["altgr", "~"]],
	},
	{
		id: "da-DK",
		name: "Danish",
		base: ["½1234567890+´", "qwertyuiopå¨", "asdfghjklæø'", NORDIC_R4.base],
		shift: ["§!\"#¤%&/()=?`", "QWERTYUIOPÅ^", "ASDFGHJKLÆØ*", NORDIC_R4.shift],
		altgr: ["  @£$€ {[]} |", "  €        ~", "            ", "\\      µ   "],
		dead: [["base", "´"], ["shift", "`"], ["base", "¨"], ["shift", "^"], ["altgr", "~"]],
	},
	{
		id: "dvorak",
		name: "Dvorak (US)",
		base: ["`1234567890[]", "',.pyfgcrl/=", "aoeuidhtns-\\", "\\;qjkxbmwvz"],
		shift: ["~!@#$%^&*(){}", '"<>PYFGCRL?+', "AOEUIDHTNS_|", "|:QJKXBMWVZ"],
	},
	{
		id: "colemak",
		name: "Colemak",
		base: ["`1234567890-=", "qwfpgjluy;[]", "arstdhneio'\\", "\\zxcvbkm,./"],
		shift: ["~!@#$%^&*()_+", "QWFPGJLUY:{}", 'ARSTDHNEIO"|', "|ZXCVBKM<>?"],
	},
];

/** Dead key + letter → composed character. */
export const COMPOSE = {
	"^": { a: "â", e: "ê", i: "î", o: "ô", u: "û", A: "Â", E: "Ê", I: "Î", O: "Ô", U: "Û" },
	"´": { a: "á", e: "é", i: "í", o: "ó", u: "ú", y: "ý", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú", Y: "Ý" },
	"`": { a: "à", e: "è", i: "ì", o: "ò", u: "ù", A: "À", E: "È", I: "Ì", O: "Ò", U: "Ù" },
	"~": { a: "ã", o: "õ", n: "ñ", A: "Ã", O: "Õ", N: "Ñ" },
	"¨": { a: "ä", e: "ë", i: "ï", o: "ö", u: "ü", y: "ÿ", A: "Ä", E: "Ë", I: "Ï", O: "Ö", U: "Ü" },
};
// US-International uses ' and " as the acute and diaeresis dead keys.
COMPOSE["'"] = { ...COMPOSE["´"], c: "ç", C: "Ç" };
COMPOSE['"'] = COMPOSE["¨"];
