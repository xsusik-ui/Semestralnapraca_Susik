const formular = document.getElementById("formular");
const sprava = document.getElementById("sprava");
const tabulka = document.getElementById("sluzby");

// Posle udaje na server, ukaze odpoved a znova nacita tabulku
async function posli(adresa, metoda, udaje) {
    try {
        const odpoved = await fetch(adresa, {
            method: metoda,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(udaje)
        });
        sprava.textContent = (await odpoved.json()).sprava;
        if (odpoved.ok) await nacitaj();
        return odpoved.ok;
    } catch (chyba) {
        sprava.textContent = "Server neodpovedá.";
        return false;
    }
}

function pole(typ, hodnota, popisok) {
    const vstup = document.createElement("input");
    vstup.type = typ;
    vstup.setAttribute("aria-label", popisok);
    if (typ === "checkbox") vstup.checked = Boolean(hodnota);
    else vstup.value = hodnota;
    return vstup;
}

async function nacitaj() {
    try {
        const odpoved = await fetch("/api/admin/sluzby");
        if (!odpoved.ok) throw new Error("Server vrátil chybu");
        const sluzby = await odpoved.json();

        tabulka.textContent = "";
        for (const sluzba of sluzby) {
            const nazov = pole("text", sluzba.nazov, "Názov");
            const popis = pole("text", sluzba.popis, "Popis");
            popis.size = 40;
            const cena = pole("number", sluzba.cena, "Cena");
            cena.min = 0;
            cena.step = 0.01;
            const aktivna = pole("checkbox", sluzba.aktivna, "Ponúkame");

            const ulozit = document.createElement("button");
            ulozit.type = "button";
            ulozit.textContent = "Uložiť";
            ulozit.addEventListener("click", () => posli(`/api/admin/sluzby/${sluzba.id}`, "PATCH", {
                nazov: nazov.value, popis: popis.value, cena: cena.value, aktivna: aktivna.checked
            }));

            const riadok = tabulka.insertRow();
            for (const prvok of [nazov, popis, cena, aktivna, ulozit]) riadok.insertCell().append(prvok);
        }
    } catch (chyba) {
        sprava.textContent = "Cenník sa nepodarilo načítať.";
    }
}

formular.addEventListener("submit", async (udalost) => {
    udalost.preventDefault();
    if (await posli("/api/admin/sluzby", "POST", Object.fromEntries(new FormData(formular)))) formular.reset();
});

nacitaj();
