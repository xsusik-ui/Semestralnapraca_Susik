// Spolocne menu pre vsetky stranky
async function vytvorMenu() {
    const menu = document.getElementById("menu");

    function odkaz(adresa, text, trieda) {
        const a = document.createElement("a");
        a.href = adresa;
        a.textContent = text;
        if (trieda) a.className = trieda;
        if (location.pathname === `/${adresa}`) a.setAttribute("aria-current", "page");
        menu.append(a);
    }

    function tlacidlo(text, akcia) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        b.addEventListener("click", () => akcia(b));
        menu.append(b);
    }

    let pouzivatel = null;
    try {
        pouzivatel = (await (await fetch("/api/ja")).json()).pouzivatel;
    } catch (chyba) {
        // server neodpoveda: ukazeme menu pre neprihlaseneho
    }

    odkaz("index.html", "Autoservis", "logo");
    odkaz("index.html", "Služby");
    if (pouzivatel) {
        odkaz("auta.html", "Moje autá");
        odkaz("objednavky.html", "Objednávky");
        // odkaz iba ukazeme; skutocnu kontrolu robi server
        if (pouzivatel.rola === "admin") {
            odkaz("admin.html", "Administrácia");
            odkaz("cennik.html", "Cenník");
            odkaz("hodiny.html", "Otváracie hodiny");
        }
    }

    const medzera = document.createElement("span");
    medzera.className = "medzera";
    menu.append(medzera);

    if (pouzivatel) {
        const meno = document.createElement("span");
        meno.textContent = pouzivatel.meno; // iba text (XSS)
        menu.append(meno);
        tlacidlo("Odhlásiť sa", async () => {
            await fetch("/api/odhlasenie", { method: "POST" });
            location.href = "index.html";
        });
    } else {
        odkaz("prihlasenie.html", "Prihlásenie");
        odkaz("registracia.html", "Registrácia");
    }

    // Prepinac svetlej a tmavej temy
    const nazov = () => document.documentElement.dataset.tema === "tmava" ? "Svetlá téma" : "Tmavá téma";
    tlacidlo(nazov(), (b) => {
        const nova = document.documentElement.dataset.tema === "tmava" ? "svetla" : "tmava";
        document.documentElement.dataset.tema = nova;
        localStorage.setItem("tema", nova);
        b.textContent = nazov();
    });
}

vytvorMenu();

// Dazd emblemov na lavom boku (ozdoba, kresby su v loga.svg)
function dazdLog() {
    const znacky = ["bmw", "audi", "mercedes", "renault", "volkswagen", "toyota", "mitsubishi"];
    const SVG = "http://www.w3.org/2000/svg";
    const dazd = document.createElement("div");
    dazd.className = "dazd";
    dazd.setAttribute("aria-hidden", "true"); // citacka obrazovky ho preskoci

    for (let i = 0; i < 14; i++) {
        const obrazok = document.createElementNS(SVG, "svg");
        const pouzi = document.createElementNS(SVG, "use");
        pouzi.setAttribute("href", `loga.svg#${znacky[i % znacky.length]}`);
        obrazok.append(pouzi);

        const velkost = 55 + Math.random() * 45;
        const trvanie = 10 + Math.random() * 10;
        obrazok.style.width = obrazok.style.height = `${velkost}px`;
        obrazok.style.left = `${(i * 37) % 80}%`;
        obrazok.style.animationDuration = `${trvanie}s`;
        obrazok.style.animationDelay = `-${(i / 14) * trvanie}s`; // hned su po celej vyske
        obrazok.style.setProperty("--vyska", `${(i * 7) % 95}vh`);
        dazd.append(obrazok);
    }
    document.body.append(dazd);
}

dazdLog();
