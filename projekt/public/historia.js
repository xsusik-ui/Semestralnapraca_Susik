// Historia oprav jedneho auta (pouziva stranka Moje auta aj Administracia)
async function ukazHistoriu(autoId) {
    const blok = document.getElementById("historia");
    const nazov = document.getElementById("historiaNazov");
    const telo = document.getElementById("historiaRiadky");
    const stavy = { nova: "Nová", v_praci: "V práci", hotova: "Hotová", zrusena: "Zrušená" };
    const den = (datum) => datum.split("-").reverse().map(Number).join(". "); // "2026-12-28" -> "28. 12. 2026"

    blok.hidden = false;
    telo.textContent = "";
    try {
        const odpoved = await fetch(`/api/auta/${autoId}/historia`);
        const vysledok = await odpoved.json();
        if (!odpoved.ok) throw new Error(vysledok.sprava);

        const { auto, zaznamy } = vysledok;
        const spolu = zaznamy.filter((z) => z.stav === "hotova").reduce((s, z) => s + Number(z.suma), 0);
        nazov.textContent = `História opráv: ${auto.znacka} ${auto.model} (${auto.spz}), hotové opravy spolu ${spolu.toFixed(2)} €`;

        for (const z of zaznamy) {
            const riadok = telo.insertRow();
            const datum = z.termin ? den(z.termin.slice(0, 10)) : den(z.vytvorena);
            for (const hodnota of [datum, z.sluzby, z.popis_problemu, stavy[z.stav], `${z.suma} €`]) {
                riadok.insertCell().textContent = hodnota; // ochrana pred XSS
            }
        }
        if (zaznamy.length === 0) {
            const bunka = telo.insertRow().insertCell();
            bunka.colSpan = 5;
            bunka.textContent = "Toto auto zatiaľ nemá žiadne záznamy.";
        }
        blok.scrollIntoView({ behavior: "smooth" });
    } catch (chyba) {
        nazov.textContent = "Históriu sa nepodarilo načítať.";
    }
}
