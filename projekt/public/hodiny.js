const formular = document.getElementById("formular");
const sprava = document.getElementById("sprava");
const tabulkaHodin = document.getElementById("hodiny");
const tabulkaDni = document.getElementById("volneDni");

const DNI = ["Pondelok", "Utorok", "Streda", "Štvrtok", "Piatok", "Sobota", "Nedeľa"];
const TYPY = { raz: "jednorazovo", rocne: "každý rok", velkanoc: "pohyblivý (Veľká noc)" };

async function posli(adresa, metoda, udaje) {
    try {
        const odpoved = await fetch(adresa, {
            method: metoda,
            headers: { "Content-Type": "application/json" },
            body: udaje && JSON.stringify(udaje)
        });
        sprava.textContent = (await odpoved.json()).sprava;
        return odpoved.ok;
    } catch (chyba) {
        sprava.textContent = "Server neodpovedá.";
        return false;
    }
}

function tlacidlo(text, akcia) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.addEventListener("click", akcia);
    return b;
}

async function nacitajHodiny() {
    const hodiny = await (await fetch("/api/hodiny")).json();
    tabulkaHodin.textContent = "";
    for (const h of hodiny) {
        const otvorene = document.createElement("input");
        otvorene.type = "checkbox";
        otvorene.checked = Boolean(h.otvorene);
        otvorene.setAttribute("aria-label", "Otvorené");
        const [od, po] = [h.od_hod, h.do_hod].map((hodnota, i) => {
            const vstup = document.createElement("input");
            vstup.type = "number";
            vstup.min = 0;
            vstup.max = 24;
            vstup.value = hodnota;
            vstup.setAttribute("aria-label", i === 0 ? "Od" : "Do");
            return vstup;
        });
        const ulozit = tlacidlo("Uložiť", () => posli(`/api/admin/hodiny/${h.den}`, "PUT", {
            otvorene: otvorene.checked, od: od.value, po: po.value
        }));

        const riadok = tabulkaHodin.insertRow();
        riadok.insertCell().textContent = DNI[h.den - 1];
        for (const prvok of [otvorene, od, po, ulozit]) riadok.insertCell().append(prvok);
    }
}

async function nacitajDni() {
    const odpoved = await fetch("/api/admin/volne-dni");
    const dni = await odpoved.json();
    tabulkaDni.textContent = "";
    for (const d of dni) {
        const riadok = tabulkaDni.insertRow();
        const datum = d.najblizsi ? d.najblizsi.split("-").reverse().map(Number).join(". ") : "–";
        for (const hodnota of [datum, d.popis, TYPY[d.typ]]) {
            riadok.insertCell().textContent = hodnota;
        }
        riadok.insertCell().append(tlacidlo("Odstrániť", async () => {
            if (!confirm(`Odstrániť voľný deň „${d.popis}“?`)) return;
            if (await posli(`/api/admin/volne-dni/${d.id}`, "DELETE")) nacitajDni();
        }));
    }
}

// Pohyblivy sviatok sa zadava posunom, ostatne datumom
formular.elements.typ.addEventListener("change", () => {
    const velkanoc = formular.elements.typ.value === "velkanoc";
    document.getElementById("poleDatum").hidden = velkanoc;
    document.getElementById("polePosun").hidden = !velkanoc;
    formular.elements.datum.disabled = velkanoc;
    formular.elements.posun.disabled = !velkanoc;
    formular.elements.posun.required = velkanoc;
});

formular.addEventListener("submit", async (udalost) => {
    udalost.preventDefault();
    if (await posli("/api/admin/volne-dni", "POST", Object.fromEntries(new FormData(formular)))) {
        formular.reset();
        formular.elements.typ.dispatchEvent(new Event("change"));
        nacitajDni();
    }
});

Promise.all([nacitajHodiny(), nacitajDni()]).catch(() => {
    sprava.textContent = "Údaje sa nepodarilo načítať.";
});
