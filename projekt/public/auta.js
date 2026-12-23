const formular = document.getElementById("formular");
const sprava = document.getElementById("sprava");
const tabulka = document.getElementById("auta");

// Nacita moje auta a vykresli ich do tabulky
async function nacitajAuta() {
    try {
        const odpoved = await fetch("/api/auta");
        if (odpoved.status === 401) { // sesia vyprsala
            location.href = "prihlasenie.html";
            return;
        }
        if (!odpoved.ok) throw new Error("Server vrátil chybu");
        const auta = await odpoved.json();

        tabulka.textContent = ""; // vymaze stare riadky
        for (const auto of auta) {
            const riadok = tabulka.insertRow();
            for (const hodnota of [auto.spz, auto.znacka, auto.model, auto.rok]) {
                riadok.insertCell().textContent = hodnota; // iba text, ziadne HTML (XSS)
            }
            const tlacidlo = document.createElement("button");
            tlacidlo.type = "button";
            tlacidlo.textContent = "Odstrániť";
            tlacidlo.addEventListener("click", () => odstranAuto(auto));
            const historia = document.createElement("button");
            historia.type = "button";
            historia.textContent = "História";
            historia.addEventListener("click", () => ukazHistoriu(auto.id));
            riadok.insertCell().append(historia, " ", tlacidlo);
        }
    } catch (chyba) {
        sprava.textContent = "Autá sa nepodarilo načítať.";
    }
}

// Odstrani auto az po potvrdeni
async function odstranAuto(auto) {
    if (!confirm(`Odstrániť auto ${auto.spz}? Nevybavené objednávky pre toto auto sa zrušia.`)) return;

    try {
        const odpoved = await fetch(`/api/auta/${auto.id}`, { method: "DELETE" });
        const vysledok = await odpoved.json();
        sprava.textContent = vysledok.sprava;
        document.getElementById("historia").hidden = true;
        nacitajAuta();
    } catch (chyba) {
        sprava.textContent = "Server neodpovedá.";
    }
}

formular.addEventListener("submit", async (udalost) => {
    udalost.preventDefault();

    try {
        const odpoved = await fetch("/api/auta", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(new FormData(formular)))
        });
        const vysledok = await odpoved.json();
        sprava.textContent = vysledok.sprava;
        if (odpoved.ok) {
            formular.reset();
            nacitajAuta();
        }
    } catch (chyba) {
        sprava.textContent = "Server neodpovedá.";
    }
});

nacitajAuta();
