const formular = document.getElementById("formular");
const sprava = document.getElementById("sprava");
const vyberAuta = document.getElementById("vyberAuta");
const vyberSluzieb = document.getElementById("vyberSluzieb");

const STAVY = { nova: "Nová", v_praci: "V práci", hotova: "Hotová", zrusena: "Zrušená" };

// GET poziadavka; ked sesia vyprsala, posle na prihlasenie
async function nacitaj(adresa) {
    const odpoved = await fetch(adresa);
    if (odpoved.status === 401) location.href = "prihlasenie.html";
    if (!odpoved.ok) throw new Error("Server vrátil chybu");
    return odpoved.json();
}

async function nacitajFormular() {
    const auta = await nacitaj("/api/auta");
    for (const auto of auta) {
        vyberAuta.add(new Option(`${auto.znacka} ${auto.model} – ${auto.spz}`, auto.id));
    }
    if (auta.length === 0) sprava.textContent = "Najprv si pridajte auto v časti Moje autá.";

    const sluzby = await nacitaj("/api/sluzby");
    for (const sluzba of sluzby) {
        const popisok = document.createElement("label");
        const policko = document.createElement("input");
        policko.type = "checkbox";
        policko.value = sluzba.id;
        policko.dataset.cena = sluzba.cena;
        if (sluzba.odtah) policko.dataset.odtah = "ano";
        popisok.append(policko, ` ${sluzba.nazov} – ${sluzba.cena} €`);
        vyberSluzieb.append(popisok, document.createElement("br"));
    }
}

// "2026-12-28 10:00" -> "28. 12. 2026 10:00"
function ukazTermin(termin) {
    if (!termin) return "–";
    const [datum, cas] = termin.split(" ");
    const [rok, mesiac, den] = datum.split("-").map(Number);
    return `${den}. ${mesiac}. ${rok} ${cas}`;
}

const datum = document.getElementById("datum");
const cas = document.getElementById("cas");

// Kalendar dovoli vyber od zajtra do 60 dni
const den = (posun) => new Date(Date.now() + posun * 86400000).toLocaleDateString("sv-SE"); // RRRR-MM-DD
datum.min = den(1);
datum.max = den(60);

// Po vybere datumu ukaze iba volne hodiny
async function naplnCasy(hodnotaDatumu, vyber) {
    vyber.length = 0;
    if (!hodnotaDatumu) return vyber.add(new Option("Najprv vyberte dátum", ""));
    const odpoved = await fetch(`/api/terminy?datum=${encodeURIComponent(hodnotaDatumu)}`);
    const vysledok = await odpoved.json();
    if (!odpoved.ok) return vyber.add(new Option(vysledok.sprava, ""));
    if (vysledok.length === 0) return vyber.add(new Option("Deň je plne obsadený", ""));
    vyber.add(new Option("Vyberte čas", ""));
    for (const hodina of vysledok) vyber.add(new Option(hodina, hodina));
}
const nacitajCasy = () => naplnCasy(datum.value, cas);
datum.addEventListener("change", nacitajCasy);

async function nacitajObjednavky() {
    const objednavky = await nacitaj("/api/objednavky");
    const tabulka = document.getElementById("objednavky");
    tabulka.textContent = "";
    for (const o of objednavky) {
        const riadok = tabulka.insertRow();
        const hodnoty = [
            !o.termin && o.odtah ? "Odťah – čo najskôr" : ukazTermin(o.termin),
            `${o.znacka} ${o.model} (${o.spz})`,
            o.sluzby,
            o.popis_problemu,
            `${o.suma} €`
        ];
        for (const hodnota of hodnoty) {
            riadok.insertCell().textContent = hodnota; // ochrana pred XSS
        }
        const stitok = document.createElement("span");
        stitok.className = `stav stav-${o.stav}`;
        stitok.textContent = STAVY[o.stav];
        riadok.insertCell(4).append(stitok); // stlpec Stav je pred sumou

        // Kym je objednavka nova, zakaznik ju moze presunut alebo zrusit
        const akcie = riadok.insertCell();
        if (o.stav === "nova") {
            if (o.termin) akcie.append(tlacidlo("Presunúť", () => presunTermin(o, akcie)), " ");
            akcie.append(tlacidlo("Zrušiť", () => zrusObjednavku(o)));
        }
    }
}

const spravaZoznam = document.getElementById("spravaZoznam");

function tlacidlo(text, akcia) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.addEventListener("click", akcia);
    return b;
}

// Posle zmenu objednavky na server a obnovi zoznam aj volne hodiny
async function zmenObjednavku(adresa, metoda, udaje) {
    try {
        const odpoved = await fetch(adresa, {
            method: metoda,
            headers: { "Content-Type": "application/json" },
            body: udaje && JSON.stringify(udaje)
        });
        spravaZoznam.textContent = (await odpoved.json()).sprava;
        await nacitajObjednavky();
        await nacitajCasy();
    } catch (chyba) {
        spravaZoznam.textContent = "Server neodpovedá.";
    }
}

function zrusObjednavku(o) {
    if (!confirm(`Zrušiť objednávku pre auto ${o.spz}?`)) return;
    zmenObjednavku(`/api/objednavky/${o.id}/zrusit`, "POST");
}

// Namiesto tlacidiel ukaze v riadku vyber noveho datumu a casu
function presunTermin(o, bunka) {
    const novyDatum = document.createElement("input");
    novyDatum.type = "date";
    novyDatum.min = den(1);
    novyDatum.max = den(60);
    novyDatum.setAttribute("aria-label", "Nový dátum");
    const novyCas = document.createElement("select");
    novyCas.setAttribute("aria-label", "Nový čas");
    novyCas.add(new Option("Najprv dátum", ""));
    novyDatum.addEventListener("change", () => naplnCasy(novyDatum.value, novyCas));

    bunka.textContent = "";
    bunka.append(novyDatum, " ", novyCas, " ",
        tlacidlo("Uložiť", () => zmenObjednavku(`/api/objednavky/${o.id}/termin`, "PATCH",
            { datum: novyDatum.value, cas: novyCas.value })),
        " ", tlacidlo("Späť", nacitajObjednavky));
}

function vybraneSluzby() {
    return [...vyberSluzieb.querySelectorAll("input:checked")];
}

// Sucet v prehliadaci je len informacny, skutocne ceny urci server
function prepocitaj() {
    const suma = vybraneSluzby().reduce((spolu, p) => spolu + Number(p.dataset.cena), 0);
    document.getElementById("spolu").textContent = `${suma.toFixed(2)} €`;
}
vyberSluzieb.addEventListener("change", prepocitaj);

// Pri odtahu sa datum a cas nevyberaju (vypnute polia nie su povinne)
function upravTermin() {
    const odtah = vybraneSluzby().some((p) => p.dataset.odtah);
    datum.disabled = odtah;
    cas.disabled = odtah;
    document.getElementById("odtahInfo").hidden = !odtah;
    document.getElementById("termin").hidden = odtah;
}
vyberSluzieb.addEventListener("change", upravTermin);

formular.addEventListener("submit", async (udalost) => {
    udalost.preventDefault();

    const udaje = {
        auto_id: vyberAuta.value,
        sluzby: vybraneSluzby().map((p) => p.value),
        popis: formular.elements.popis.value,
        datum: datum.value,
        cas: cas.value
    };

    try {
        const odpoved = await fetch("/api/objednavky", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(udaje)
        });
        const vysledok = await odpoved.json();
        sprava.textContent = vysledok.sprava;
        if (odpoved.ok) {
            formular.reset();
            prepocitaj();
            upravTermin();
            await nacitajCasy();
            await nacitajObjednavky();
        }
    } catch (chyba) {
        sprava.textContent = "Server neodpovedá.";
    }
});

Promise.all([nacitajFormular(), nacitajObjednavky()]).catch(() => {
    sprava.textContent = "Údaje sa nepodarilo načítať.";
});
