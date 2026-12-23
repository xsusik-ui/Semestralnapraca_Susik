const filter = document.getElementById("filter");
const sprava = document.getElementById("sprava");
const tabulka = document.getElementById("objednavky");

const STAVY = { nova: "Nová", v_praci: "V práci", hotova: "Hotová", zrusena: "Zrušená" };

// "2026-12-28" -> "28. 12. 2026"
function ukazDatum(datum) {
    const [rok, mesiac, den] = datum.split("-").map(Number);
    return `${den}. ${mesiac}. ${rok}`;
}

// Kalendar: karta pre kazdy den, v nej casy a klienti
async function nacitajKalendar() {
    const prehlad = document.getElementById("prehlad");
    const kalendar = document.getElementById("kalendar");
    try {
        const odpoved = await fetch("/api/admin/kalendar");
        if (!odpoved.ok) throw new Error("Server vrátil chybu");
        const terminy = await odpoved.json();

        const klienti = new Set(terminy.map((t) => t.klient_id)).size;
        prehlad.textContent = `Objednaných návštev: ${terminy.length}, klientov: ${klienti}`;

        const dni = Map.groupBy(terminy, (t) => t.datum);
        kalendar.textContent = "";
        for (const [datum, navstevy] of dni) {
            const karta = document.createElement("article");
            karta.className = "karta";
            const nadpis = document.createElement("h3");
            if (datum === null) { // odtahy nemaju termin
                nadpis.textContent = `Odťah – čo najskôr (${navstevy.length})`;
            } else {
                const denVTyzdni = new Date(`${datum}T12:00`).toLocaleDateString("sk-SK", { weekday: "long" });
                nadpis.textContent = `${denVTyzdni} ${ukazDatum(datum)} (${navstevy.length})`;
            }
            karta.append(nadpis);
            for (const n of navstevy) {
                const riadok = document.createElement("p");
                const kto = `${n.meno}, ${n.znacka} ${n.model} (${n.spz})`;
                // pri odtahu je dolezite miesto a telefon z popisu
                riadok.textContent = n.cas ? `${n.cas} – ${kto}` : `${kto}: ${n.popis_problemu}`;
                karta.append(riadok);
            }
            kalendar.append(karta);
        }
    } catch (chyba) {
        prehlad.textContent = "Kalendár sa nepodarilo načítať.";
    }
}
nacitajKalendar();

async function nacitajObjednavky() {
    // z formulara spravi napr. ?spz=BA&stav=nova&zoradit=suma&smer=ASC
    const parametre = new URLSearchParams(new FormData(filter));

    try {
        const odpoved = await fetch(`/api/admin/objednavky?${parametre}`);
        if (!odpoved.ok) throw new Error("Server vrátil chybu");
        const objednavky = await odpoved.json();

        tabulka.textContent = "";
        for (const o of objednavky) {
            const riadok = tabulka.insertRow();
            const hodnoty = [
                o.termin ? `${ukazDatum(o.termin.slice(0, 10))} ${o.termin.slice(11)}` : o.odtah ? "Odťah" : "–",
                o.meno,
                `${o.znacka} ${o.model} (${o.spz})`,
                o.sluzby,
                o.popis_problemu,
                `${o.suma} €`
            ];
            for (const hodnota of hodnoty) {
                riadok.insertCell().textContent = hodnota; // ochrana pred XSS
            }
            riadok.insertCell().append(vyberStavu(o));

            // klik na auto ukaze jeho historiu
            const auto = document.createElement("button");
            auto.type = "button";
            auto.className = "odkaz";
            auto.title = "História opráv";
            auto.textContent = riadok.cells[2].textContent;
            auto.addEventListener("click", () => ukazHistoriu(o.auto_id));
            riadok.cells[2].replaceChildren(auto);
        }
    } catch (chyba) {
        sprava.textContent = "Objednávky sa nepodarilo načítať. Ste prihlásený ako admin?";
    }
}

// Rozbalovaci zoznam, ktorym admin meni stav objednavky
function vyberStavu(objednavka) {
    const vyber = document.createElement("select");
    vyber.className = `stav stav-${objednavka.stav}`; // farba podla stavu
    for (const [hodnota, text] of Object.entries(STAVY)) {
        vyber.add(new Option(text, hodnota, false, hodnota === objednavka.stav));
    }
    vyber.addEventListener("change", async () => {
        try {
            const odpoved = await fetch(`/api/admin/objednavky/${objednavka.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ stav: vyber.value })
            });
            sprava.textContent = (await odpoved.json()).sprava;
        } catch (chyba) {
            sprava.textContent = "Server neodpovedá.";
        }
        nacitajObjednavky();
        nacitajKalendar();
        nacitajEmaily();
    });
    return vyber;
}

const STAVY_EMAILU = { ulozeny: "uložený (bez mail.json)", odoslany: "odoslaný", chyba: "chyba" };

async function nacitajEmaily() {
    const telo = document.getElementById("emaily");
    try {
        const odpoved = await fetch("/api/admin/emaily");
        if (!odpoved.ok) throw new Error("Server vrátil chybu");
        const emaily = await odpoved.json();
        telo.textContent = "";
        for (const e of emaily) {
            const riadok = telo.insertRow();
            const kedy = `${ukazDatum(e.kedy.slice(0, 10))} ${e.kedy.slice(11)}`;
            for (const hodnota of [kedy, e.prijemca, e.predmet, e.text, STAVY_EMAILU[e.stav]]) {
                riadok.insertCell().textContent = hodnota; // ochrana pred XSS
            }
        }
    } catch (chyba) {
        sprava.textContent = "E-maily sa nepodarilo načítať.";
    }
}
nacitajEmaily();

filter.addEventListener("input", nacitajObjednavky); // filtruje hned pri zmene
filter.addEventListener("submit", (udalost) => udalost.preventDefault()); // Enter neobnovi stranku
nacitajObjednavky();
