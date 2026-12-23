// Vypyta si sluzby zo servera a vykresli ich do stranky
async function nacitajSluzby() {
    try {
        const odpoved = await fetch("/api/sluzby");
        if (!odpoved.ok) throw new Error("Server vrátil chybu");
        const sluzby = await odpoved.json();

        const zoznam = document.getElementById("sluzby");
        for (const sluzba of sluzby) {
            const karta = document.createElement("article");
            karta.className = "karta";
            // textContent vlozi iba text, nie HTML (ochrana pred XSS)
            for (const [znacka, text, trieda] of [
                ["h3", sluzba.nazov],
                ["p", sluzba.popis],
                ["p", `${sluzba.cena} €`, "cena"]
            ]) {
                const prvok = document.createElement(znacka);
                prvok.textContent = text;
                if (trieda) prvok.className = trieda;
                karta.append(prvok);
            }
            zoznam.append(karta);
        }
    } catch (chyba) {
        document.getElementById("chyba").textContent = "Služby sa nepodarilo načítať.";
    }
}

// Otvaracie hodiny z databazy
async function nacitajHodiny() {
    const DNI = ["Pondelok", "Utorok", "Streda", "Štvrtok", "Piatok", "Sobota", "Nedeľa"];
    try {
        const odpoved = await fetch("/api/hodiny");
        if (!odpoved.ok) throw new Error("Server vrátil chybu");
        for (const h of await odpoved.json()) {
            const polozka = document.createElement("li");
            polozka.textContent = `${DNI[h.den - 1]}: ${h.otvorene ? `${h.od_hod}:00 – ${h.do_hod}:00` : "zatvorené"}`;
            document.getElementById("hodiny").append(polozka);
        }
    } catch (chyba) {
        document.getElementById("chyba").textContent = "Otváracie hodiny sa nepodarilo načítať.";
    }
}

nacitajSluzby();
nacitajHodiny();
