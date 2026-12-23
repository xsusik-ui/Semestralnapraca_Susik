// Terminy: kedy je servis otvoreny (hodiny a volne dni su v databaze)
const db = require("./db");

const DEN_MS = 86400000;

// Velkonocna nedela v danom roku (znamy vypocet Meeus/Jones/Butcher)
function velkaNoc(rok) {
    const a = rok % 19;
    const b = Math.floor(rok / 100);
    const c = rok % 100;
    const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mesiac = Math.floor((h + l - 7 * m + 114) / 31);
    const den = ((h + l - 7 * m + 114) % 31) + 1;
    return Date.UTC(rok, mesiac - 1, den);
}

// Skutocny datum v tvare RRRR-MM-DD (30. februar neprejde)
function platnyDatum(datum) {
    if (typeof datum !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(datum)) return false;
    const den = new Date(`${datum}T00:00:00Z`);
    return !Number.isNaN(den.getTime()) && den.toISOString().slice(0, 10) === datum;
}

// Hodiny, na ktore sa da v dany den objednat:
//   null = datum mimo rozsahu (povolene je od zajtra najviac 60 dni)
//   []   = zatvorene (podla otvaracich hodin alebo volny den)
async function hodinyDna(datum, spojenie = db) {
    if (!platnyDatum(datum)) return null;
    const den = new Date(`${datum}T00:00:00Z`);
    const teraz = new Date();
    const dnes = Date.UTC(teraz.getFullYear(), teraz.getMonth(), teraz.getDate());
    const oDni = (den.getTime() - dnes) / DEN_MS;
    if (oDni < 1 || oDni > 60) return null;

    const posun = (den.getTime() - velkaNoc(den.getUTCFullYear())) / DEN_MS;
    const [volno] = await spojenie.execute(
        "SELECT id FROM volne_dni WHERE datum = ? OR mesiac_den = ? OR posun_velka_noc = ?",
        [datum, datum.slice(5), posun]
    );
    if (volno.length > 0) return [];

    const cisloDna = den.getUTCDay() || 7; // nedela je v JavaScripte 0, u nas 7
    const [riadky] = await spojenie.execute(
        "SELECT od_hod, do_hod FROM otvaracie_hodiny WHERE den = ? AND otvorene = 1",
        [cisloDna]
    );
    if (riadky.length === 0) return [];

    // kazdu celu hodinu jedno auto
    const hodiny = [];
    for (let h = riadky[0].od_hod; h < riadky[0].do_hod; h++) {
        hodiny.push(`${String(h).padStart(2, "0")}:00`);
    }
    return hodiny;
}

module.exports = { velkaNoc, platnyDatum, hodinyDna };
