const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const crypto = require("crypto");
const db = require("./db");
const { velkaNoc, platnyDatum, hodinyDna } = require("./terminy");
const { oznamZmenuStavu } = require("./posta");

const app = express();
const PORT = process.env.PORT || 3000;

// Neprezradzame, na com server bezi
app.disable("x-powered-by");

// Bezpecnostne hlavicky: prehliadac spusti iba nase vlastne subory (poistka proti XSS)
app.use((req, res, next) => {
    res.set("Content-Security-Policy", "default-src 'self'; form-action 'self'; base-uri 'none'");
    res.set("X-Content-Type-Options", "nosniff");
    next();
});

// Telo poziadavky v JSON bude v req.body
app.use(express.json());

// Sesie: udaje su na serveri, v cookie je iba nahodne ID sesie.
// Sesie su v pamati, po restarte servera sa treba prihlasit znova.
app.use(session({
    name: "sid",
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"), // podpis cookie
    resave: false,
    saveUninitialized: false, // cookie vznikne az po prihlaseni
    cookie: {
        httpOnly: true,      // JavaScript v stranke cookie neprecita
        sameSite: "lax",     // ine stranky ju neposlu s POST poziadavkou
        maxAge: 60 * 60 * 1000 // 1 hodina
    }
}));

// Pusti dalej iba prihlaseneho pouzivatela
function vyzadujPrihlasenie(req, res, next) {
    if (req.session.pouzivatel) return next();
    if (req.path.startsWith("/api/")) {
        return res.status(401).json({ sprava: "Najprv sa prihláste" });
    }
    res.redirect("/prihlasenie.html");
}

// Pusti dalej iba admina (mechanika)
function vyzadujAdmina(req, res, next) {
    if (req.session.pouzivatel?.rola === "admin") return next();
    res.status(403).json({ sprava: "Prístup iba pre administrátora" });
}

// Chranene stranky NIE su v priecinku public, takze sa k nim da dostat
// iba cez tieto adresy, teda az po kontrole.
const stranka = (nazov) => (req, res) => res.sendFile(path.join(__dirname, "chranene", nazov));

app.get("/auta.html", vyzadujPrihlasenie, stranka("auta.html"));
app.get("/objednavky.html", vyzadujPrihlasenie, stranka("objednavky.html"));
app.get("/admin.html", vyzadujPrihlasenie, vyzadujAdmina, stranka("admin.html"));
app.get("/cennik.html", vyzadujPrihlasenie, vyzadujAdmina, stranka("cennik.html"));
app.get("/hodiny.html", vyzadujPrihlasenie, vyzadujAdmina, stranka("hodiny.html"));

// Prehliadac dostane iba subory z priecinka public (nie server.js ani db.js)
app.use(express.static(path.join(__dirname, "public")));

// Zoznam sluzieb z databazy
app.get("/api/sluzby", async (req, res) => {
    try {
        const [sluzby] = await db.query("SELECT id, nazov, popis, cena, odtah FROM sluzby WHERE aktivna = 1 ORDER BY nazov");
        res.json(sluzby);
    } catch (chyba) {
        console.error(chyba); // detail vidi iba programator v terminali
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Registracia noveho zakaznika
app.post("/api/registracia", async (req, res) => {
    const { meno, email, heslo } = req.body || {};

    // 1. Kontrola na serveri (kontrolu v prehliadaci sa da obist)
    if (typeof meno !== "string" || typeof email !== "string" || typeof heslo !== "string") {
        return res.status(400).json({ sprava: "Vyplňte meno, e-mail aj heslo" });
    }
    const cisteMeno = meno.trim();
    const cistyEmail = email.trim().toLowerCase();

    if (cisteMeno.length < 2 || cisteMeno.length > 100) {
        return res.status(400).json({ sprava: "Meno musí mať 2 až 100 znakov" });
    }
    if (cistyEmail.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cistyEmail)) {
        return res.status(400).json({ sprava: "Neplatný e-mail" });
    }
    // bcrypt pouzije najviac 72 bajtov hesla
    if (heslo.length < 8 || Buffer.byteLength(heslo) > 72) {
        return res.status(400).json({ sprava: "Heslo musí mať aspoň 8 znakov a nesmie byť príliš dlhé" });
    }

    try {
        // 2. Z hesla spravime hash
        const hesloHash = await bcrypt.hash(heslo, 10);

        // 3. Otazniky = pripraveny dopyt (ochrana pred SQL Injection).
        // Rolu neposiela pouzivatel, databaza nastavi 'zakaznik'.
        await db.execute(
            "INSERT INTO pouzivatelia (meno, email, heslo_hash) VALUES (?, ?, ?)",
            [cisteMeno, cistyEmail, hesloHash]
        );
        res.status(201).json({ sprava: "Registrácia prebehla úspešne" });
    } catch (chyba) {
        if (chyba.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ sprava: "Tento e-mail je už zaregistrovaný" });
        }
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Ochrana proti hadaniu hesla: po 5 neuspesnych pokusoch 15 minut pauza.
// Pocita sa v pamati, pre kazdu dvojicu IP adresa + e-mail.
const pokusy = new Map();
const MAX_POKUSOV = 5;
const BLOKOVANIE = 15 * 60 * 1000;

// Prihlasenie
app.post("/api/prihlasenie", async (req, res) => {
    const { email, heslo } = req.body || {};
    if (typeof email !== "string" || typeof heslo !== "string" || !email || !heslo) {
        return res.status(400).json({ sprava: "Zadajte e-mail aj heslo" });
    }

    const kluc = `${req.ip} ${email.trim().toLowerCase()}`;
    let zaznam = pokusy.get(kluc);
    if (!zaznam || Date.now() - zaznam.od > BLOKOVANIE) zaznam = { pocet: 0, od: Date.now() };
    if (zaznam.pocet >= MAX_POKUSOV) {
        return res.status(429).json({ sprava: "Príliš veľa pokusov, skúste to o 15 minút" });
    }
    zaznam.pocet++; // pocitame hned, aby sa limit nedal obist naraz poslanymi poziadavkami
    pokusy.set(kluc, zaznam);

    try {
        const [riadky] = await db.execute(
            "SELECT id, meno, rola, heslo_hash FROM pouzivatelia WHERE email = ?",
            [email.trim().toLowerCase()]
        );
        const pouzivatel = riadky[0];
        const hesloSedi = pouzivatel && await bcrypt.compare(heslo, pouzivatel.heslo_hash);

        // Rovnaka sprava pre zly e-mail aj zle heslo: utocnik nezisti, ktore e-maily existuju
        if (!hesloSedi) {
            return res.status(401).json({ sprava: "Nesprávny e-mail alebo heslo" });
        }

        pokusy.delete(kluc); // spravne heslo, pocitadlo sa vynuluje

        // Nove ID sesie po prihlaseni (ochrana pred session fixation)
        req.session.regenerate((chyba) => {
            if (chyba) {
                console.error(chyba);
                return res.status(500).json({ sprava: "Chyba servera" });
            }
            req.session.pouzivatel = { id: pouzivatel.id, meno: pouzivatel.meno, rola: pouzivatel.rola };
            res.json({ sprava: "Prihlásenie úspešné" });
        });
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Kto je prave prihlaseny
app.get("/api/ja", (req, res) => {
    res.json({ pouzivatel: req.session.pouzivatel || null });
});

// Odhlasenie: sesia sa zmaze na serveri aj cookie v prehliadaci
app.post("/api/odhlasenie", (req, res) => {
    req.session.destroy((chyba) => {
        if (chyba) {
            console.error(chyba);
            return res.status(500).json({ sprava: "Chyba servera" });
        }
        res.clearCookie("sid");
        res.json({ sprava: "Odhlásenie úspešné" });
    });
});

// Moje auta: ID majitela berieme zo sesie, nie z prehliadaca
app.get("/api/auta", vyzadujPrihlasenie, async (req, res) => {
    try {
        const [auta] = await db.execute(
            "SELECT id, spz, znacka, model, rok FROM auta WHERE pouzivatel_id = ? AND vyradene = 0 ORDER BY znacka, model",
            [req.session.pouzivatel.id]
        );
        res.json(auta);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Pridanie auta
app.post("/api/auta", vyzadujPrihlasenie, async (req, res) => {
    const { spz, znacka, model, rok } = req.body || {};
    if (typeof spz !== "string" || typeof znacka !== "string" || typeof model !== "string") {
        return res.status(400).json({ sprava: "Vyplňte všetky polia" });
    }
    const cistaSpz = spz.replace(/[\s-]/g, "").toUpperCase(); // "ba 123-ab" -> "BA123AB"
    const cistaZnacka = znacka.trim();
    const cistyModel = model.trim();
    const cisloRok = Number(rok);

    if (!/^[A-Z0-9]{5,10}$/.test(cistaSpz)) {
        return res.status(400).json({ sprava: "ŠPZ musí mať 5 až 10 písmen a číslic" });
    }
    if (!cistaZnacka || cistaZnacka.length > 50 || !cistyModel || cistyModel.length > 50) {
        return res.status(400).json({ sprava: "Značka a model musia mať 1 až 50 znakov" });
    }
    if (!Number.isInteger(cisloRok) || cisloRok < 1950 || cisloRok > new Date().getFullYear() + 1) {
        return res.status(400).json({ sprava: "Neplatný rok výroby" });
    }

    try {
        await db.execute(
            "INSERT INTO auta (pouzivatel_id, spz, znacka, model, rok) VALUES (?, ?, ?, ?, ?)",
            [req.session.pouzivatel.id, cistaSpz, cistaZnacka, cistyModel, cisloRok]
        );
        res.status(201).json({ sprava: "Auto bolo pridané" });
    } catch (chyba) {
        if (chyba.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ sprava: "Auto s touto ŠPZ už existuje" });
        }
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Odstranenie auta: riadok v databaze ostane (historia oprav), iba sa oznaci ako vyradene
app.delete("/api/auta/:id", vyzadujPrihlasenie, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
        return res.status(400).json({ sprava: "Neplatné auto" });
    }

    let spojenie;
    try {
        spojenie = await db.getConnection();
        await spojenie.beginTransaction();

        // Iba vlastne auto; FOR UPDATE ho zamkne, kym transakcia neskonci
        const [auta] = await spojenie.execute(
            "SELECT id FROM auta WHERE id = ? AND pouzivatel_id = ? AND vyradene = 0 FOR UPDATE",
            [id, req.session.pouzivatel.id]
        );
        if (auta.length === 0) {
            await spojenie.rollback();
            return res.status(404).json({ sprava: "Auto neexistuje" });
        }
        const [vPraci] = await spojenie.execute(
            "SELECT id FROM objednavky WHERE auto_id = ? AND stav = 'v_praci' FOR UPDATE",
            [id]
        );
        if (vPraci.length > 0) {
            await spojenie.rollback();
            return res.status(409).json({ sprava: "Auto je práve v servise, nedá sa odstrániť" });
        }

        // Nevybavene objednavky sa zrusia a ich terminy sa uvolnia
        await spojenie.execute("UPDATE objednavky SET stav = 'zrusena' WHERE auto_id = ? AND stav = 'nova'", [id]);
        await spojenie.execute("UPDATE auta SET vyradene = 1 WHERE id = ?", [id]);

        await spojenie.commit();
        res.json({ sprava: "Auto bolo odstránené" });
    } catch (chyba) {
        if (spojenie) await spojenie.rollback().catch(() => {});
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    } finally {
        if (spojenie) spojenie.release();
    }
});

// Historia oprav jedneho auta: vidi ju majitel auta a admin
app.get("/api/auta/:id/historia", vyzadujPrihlasenie, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
        return res.status(400).json({ sprava: "Neplatné auto" });
    }
    const jeAdmin = req.session.pouzivatel.rola === "admin";
    try {
        const [auta] = await db.execute(
            "SELECT spz, znacka, model, rok, pouzivatel_id, vyradene FROM auta WHERE id = ?",
            [id]
        );
        const auto = auta[0];
        // cudzie auto sa tvari, ze neexistuje
        if (!auto || (!jeAdmin && (auto.pouzivatel_id !== req.session.pouzivatel.id || auto.vyradene))) {
            return res.status(404).json({ sprava: "Auto neexistuje" });
        }
        const [zaznamy] = await db.execute(
            `SELECT o.id, o.stav, o.popis_problemu, DATE_FORMAT(o.termin, '%Y-%m-%d %H:%i') AS termin,
                    DATE_FORMAT(o.vytvorena, '%Y-%m-%d') AS vytvorena,
                    GROUP_CONCAT(s.nazov ORDER BY s.nazov SEPARATOR ', ') AS sluzby,
                    SUM(os.cena) AS suma
             FROM objednavky o
             JOIN objednavka_sluzby os ON os.objednavka_id = o.id
             JOIN sluzby s ON s.id = os.sluzba_id
             WHERE o.auto_id = ?
             GROUP BY o.id, o.stav, o.popis_problemu, o.termin, o.vytvorena
             ORDER BY COALESCE(o.termin, o.vytvorena) DESC`,
            [id]
        );
        res.json({ auto: { spz: auto.spz, znacka: auto.znacka, model: auto.model, rok: auto.rok }, zaznamy });
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Moje objednavky: cez auta sa dostaneme k majitelovi
app.get("/api/objednavky", vyzadujPrihlasenie, async (req, res) => {
    try {
        const [objednavky] = await db.execute(
            `SELECT o.id, o.stav, o.popis_problemu, DATE_FORMAT(o.termin, '%Y-%m-%d %H:%i') AS termin, a.spz, a.znacka, a.model,
                    GROUP_CONCAT(s.nazov ORDER BY s.nazov SEPARATOR ', ') AS sluzby,
                    SUM(os.cena) AS suma, MAX(s.odtah) AS odtah
             FROM objednavky o
             JOIN auta a ON a.id = o.auto_id
             JOIN objednavka_sluzby os ON os.objednavka_id = o.id
             JOIN sluzby s ON s.id = os.sluzba_id
             WHERE a.pouzivatel_id = ?
             GROUP BY o.id, o.stav, o.popis_problemu, o.termin, a.spz, a.znacka, a.model
             ORDER BY (o.termin IS NULL AND o.stav IN ('nova', 'v_praci')) DESC, o.termin DESC`,
            [req.session.pouzivatel.id]
        );
        res.json(objednavky);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Otvaracie hodiny (verejne, ukazuju sa na uvodnej stranke)
app.get("/api/hodiny", async (req, res) => {
    try {
        const [hodiny] = await db.query("SELECT den, otvorene, od_hod, do_hod FROM otvaracie_hodiny ORDER BY den");
        res.json(hodiny);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Volne hodiny vo vybrany den (bez udajov o cudzich zakaznikoch)
app.get("/api/terminy", vyzadujPrihlasenie, async (req, res) => {
    const { datum } = req.query;
    try {
        const hodiny = await hodinyDna(datum);
        if (hodiny === null) {
            return res.status(400).json({ sprava: "Vyberte deň od zajtra najviac 60 dní dopredu" });
        }
        if (hodiny.length === 0) {
            return res.status(400).json({ sprava: "V tento deň máme zatvorené" });
        }
        const [obsadene] = await db.execute(
            "SELECT DATE_FORMAT(obsadeny_termin, '%H:%i') AS cas FROM objednavky WHERE DATE(obsadeny_termin) = ?",
            [datum]
        );
        const zabrane = obsadene.map((r) => r.cas);
        res.json(hodiny.filter((h) => !zabrane.includes(h)));
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Zakaznik presunie svoj termin (iba kym je objednavka nova)
app.patch("/api/objednavky/:id/termin", vyzadujPrihlasenie, async (req, res) => {
    const id = Number(req.params.id);
    const { datum, cas } = req.body || {};
    if (!Number.isInteger(id)) {
        return res.status(400).json({ sprava: "Neplatná objednávka" });
    }
    try {
        const hodiny = await hodinyDna(datum);
        if (!hodiny || !hodiny.includes(cas)) {
            return res.status(400).json({ sprava: "Vyberte platný dátum a čas" });
        }
        // Jeden UPDATE naraz skontroluje majitela aj stav
        const [vysledok] = await db.execute(
            `UPDATE objednavky o JOIN auta a ON a.id = o.auto_id
             SET o.termin = ?
             WHERE o.id = ? AND a.pouzivatel_id = ? AND o.stav = 'nova' AND o.termin IS NOT NULL`,
            [`${datum} ${cas}:00`, id, req.session.pouzivatel.id]
        );
        if (vysledok.affectedRows === 0) {
            return res.status(409).json({ sprava: "Túto objednávku už nemožno presunúť" });
        }
        res.json({ sprava: "Termín bol presunutý" });
    } catch (chyba) {
        if (chyba.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ sprava: "Tento termín je už obsadený, vyberte iný" });
        }
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Zakaznik zrusi svoju objednavku (iba kym je nova); termin sa uvolni
app.post("/api/objednavky/:id/zrusit", vyzadujPrihlasenie, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
        return res.status(400).json({ sprava: "Neplatná objednávka" });
    }
    try {
        const [vysledok] = await db.execute(
            `UPDATE objednavky o JOIN auta a ON a.id = o.auto_id
             SET o.stav = 'zrusena'
             WHERE o.id = ? AND a.pouzivatel_id = ? AND o.stav = 'nova'`,
            [id, req.session.pouzivatel.id]
        );
        if (vysledok.affectedRows === 0) {
            return res.status(409).json({ sprava: "Túto objednávku už nemožno zrušiť" });
        }
        res.json({ sprava: "Objednávka bola zrušená" });
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Nova objednavka
app.post("/api/objednavky", vyzadujPrihlasenie, async (req, res) => {
    const { auto_id, sluzby, popis, datum, cas } = req.body || {};
    const autoId = Number(auto_id);
    const cistyPopis = typeof popis === "string" ? popis.trim() : "";

    if (!Number.isInteger(autoId)) {
        return res.status(400).json({ sprava: "Vyberte auto" });
    }
    if (!Array.isArray(sluzby) || sluzby.length === 0 || sluzby.length > 20) {
        return res.status(400).json({ sprava: "Vyberte aspoň jednu službu" });
    }
    const idSluzieb = [...new Set(sluzby.map(Number))]; // bez duplikatov
    if (!idSluzieb.every(Number.isInteger)) {
        return res.status(400).json({ sprava: "Neplatná služba" });
    }
    if (cistyPopis.length < 3 || cistyPopis.length > 500) {
        return res.status(400).json({ sprava: "Popis musí mať 3 až 500 znakov" });
    }

    // Transakcia: bud sa zapise vsetko, alebo nic
    let spojenie;
    try {
        spojenie = await db.getConnection();
        await spojenie.beginTransaction();

        // Patri auto prihlasenemu pouzivatelovi?
        const [auta] = await spojenie.execute(
            "SELECT id FROM auta WHERE id = ? AND pouzivatel_id = ? AND vyradene = 0 FOR UPDATE",
            [autoId, req.session.pouzivatel.id]
        );
        // Ceny berieme z databazy, nie z prehliadaca
        const otazniky = idSluzieb.map(() => "?").join(", ");
        const [vybrane] = await spojenie.execute(
            `SELECT id, cena, odtah FROM sluzby WHERE aktivna = 1 AND id IN (${otazniky})`,
            idSluzieb
        );
        if (auta.length === 0 || vybrane.length !== idSluzieb.length) {
            await spojenie.rollback();
            return res.status(400).json({ sprava: "Neplatné auto alebo služba" });
        }

        // Datum a cas treba vzdy okrem odtahu
        const odtah = vybrane.some((s) => s.odtah);
        const hodiny = odtah ? [] : await hodinyDna(datum, spojenie);
        if (!odtah && (!hodiny || !hodiny.includes(cas))) {
            await spojenie.rollback();
            return res.status(400).json({ sprava: "Vyberte platný dátum a čas" });
        }

        const [vysledok] = await spojenie.execute(
            "INSERT INTO objednavky (auto_id, termin, popis_problemu) VALUES (?, ?, ?)",
            [autoId, odtah ? null : `${datum} ${cas}:00`, cistyPopis]
        );
        for (const sluzba of vybrane) {
            await spojenie.execute(
                "INSERT INTO objednavka_sluzby (objednavka_id, sluzba_id, cena) VALUES (?, ?, ?)",
                [vysledok.insertId, sluzba.id, sluzba.cena]
            );
        }

        await spojenie.commit();
        res.status(201).json({ sprava: "Objednávka bola vytvorená" });
    } catch (chyba) {
        if (spojenie) await spojenie.rollback().catch(() => {});
        // UNIQUE v databaze: niekto iny bol s tymto terminom rychlejsi
        if (chyba.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ sprava: "Tento termín je už obsadený, vyberte iný" });
        }
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    } finally {
        if (spojenie) spojenie.release(); // vratime spojenie do poolu
    }
});

// Admin: vsetky objednavky s filtrovanim a zoradenim
const STAVY = ["nova", "v_praci", "hotova", "zrusena"];

// Nazov stlpca sa neda poslat cez ?, preto povolujeme iba hodnoty z tohto zoznamu
const ZORADENIE = { datum: "o.termin", klient: "p.meno", suma: "suma", stav: "o.stav" };

app.get("/api/admin/objednavky", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    const { spz, stav, zoradit, smer } = req.query;
    const podmienky = [];
    const parametre = [];

    if (typeof spz === "string" && spz.trim() !== "") {
        podmienky.push("a.spz LIKE ?");
        parametre.push(`%${spz.replace(/[\s-]/g, "")}%`);
    }
    if (STAVY.includes(stav)) {
        podmienky.push("o.stav = ?");
        parametre.push(stav);
    }
    const kde = podmienky.length ? "WHERE " + podmienky.join(" AND ") : "";
    const stlpec = Object.hasOwn(ZORADENIE, zoradit) ? ZORADENIE[zoradit] : "o.termin";
    const poradie = smer === "ASC" ? "ASC" : "DESC";

    try {
        const [objednavky] = await db.execute(
            `SELECT o.id, o.stav, o.popis_problemu, DATE_FORMAT(o.termin, '%Y-%m-%d %H:%i') AS termin, p.meno, o.auto_id, a.spz, a.znacka, a.model,
                    GROUP_CONCAT(s.nazov ORDER BY s.nazov SEPARATOR ', ') AS sluzby,
                    SUM(os.cena) AS suma, MAX(s.odtah) AS odtah
             FROM objednavky o
             JOIN auta a ON a.id = o.auto_id
             JOIN pouzivatelia p ON p.id = a.pouzivatel_id
             JOIN objednavka_sluzby os ON os.objednavka_id = o.id
             JOIN sluzby s ON s.id = os.sluzba_id
             ${kde}
             GROUP BY o.id, o.stav, o.popis_problemu, o.termin, p.meno, o.auto_id, a.spz, a.znacka, a.model
             ORDER BY ${stlpec} ${poradie}`,
            parametre
        );
        res.json(objednavky);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Admin: kalendar - kto a kedy pride (od dnes, bez zrusenych)
app.get("/api/admin/kalendar", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    try {
        const [terminy] = await db.execute(
            `SELECT DATE_FORMAT(o.termin, '%Y-%m-%d') AS datum, DATE_FORMAT(o.termin, '%H:%i') AS cas,
                    p.id AS klient_id, p.meno, a.znacka, a.model, a.spz, o.popis_problemu
             FROM objednavky o
             JOIN auta a ON a.id = o.auto_id
             JOIN pouzivatelia p ON p.id = a.pouzivatel_id
             WHERE (o.termin >= CURDATE() AND o.stav <> 'zrusena')
                OR (o.termin IS NULL AND o.stav IN ('nova', 'v_praci') AND EXISTS (
                        SELECT 1 FROM objednavka_sluzby os JOIN sluzby s ON s.id = os.sluzba_id
                        WHERE os.objednavka_id = o.id AND s.odtah = 1))
             ORDER BY o.termin` // NULL (odtah) ide ako prvy
        );
        res.json(terminy);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Admin: zmena stavu objednavky
app.patch("/api/admin/objednavky/:id", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    const id = Number(req.params.id);
    const { stav } = req.body || {};
    if (!Number.isInteger(id) || !STAVY.includes(stav)) {
        return res.status(400).json({ sprava: "Neplatné údaje" });
    }

    try {
        // Objednavku vyradeneho auta uz nemozno znova otvorit
        if (stav === "nova" || stav === "v_praci") {
            const [vyradene] = await db.execute(
                "SELECT o.id FROM objednavky o JOIN auta a ON a.id = o.auto_id WHERE o.id = ? AND a.vyradene = 1",
                [id]
            );
            if (vyradene.length > 0) {
                return res.status(409).json({ sprava: "Zákazník toto auto odstránil" });
            }
        }
        const [povodne] = await db.execute("SELECT stav FROM objednavky WHERE id = ?", [id]);
        if (povodne.length === 0) {
            return res.status(404).json({ sprava: "Objednávka neexistuje" });
        }
        await db.execute("UPDATE objednavky SET stav = ? WHERE id = ?", [stav, id]);
        if (povodne[0].stav !== stav) {
            // chyba e-mailu nesmie pokazit zmenu stavu, ktora uz prebehla
            await oznamZmenuStavu(id, stav).catch((chyba) => console.error(chyba));
        }
        res.json({ sprava: "Stav bol zmenený" });
    } catch (chyba) {
        if (chyba.code === "ER_DUP_ENTRY") { // obnovenie zrusenej, ktorej termin uz ma niekto iny
            return res.status(409).json({ sprava: "Termín tejto objednávky už má niekto iný" });
        }
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// ---------- Admin: cennik ----------

// Skontroluje udaje sluzby; vrati hodnoty alebo text chyby
function udajeSluzby(telo) {
    const { nazov, popis, cena } = telo || {};
    if (typeof nazov !== "string" || typeof popis !== "string") return "Vyplňte názov aj popis";
    const cistyNazov = nazov.trim();
    const cistyPopis = popis.trim();
    const cislo = Number(cena);
    if (cistyNazov.length < 2 || cistyNazov.length > 100) return "Názov musí mať 2 až 100 znakov";
    if (cistyPopis.length < 2 || cistyPopis.length > 255) return "Popis musí mať 2 až 255 znakov";
    if (cena === "" || !Number.isFinite(cislo) || cislo < 0 || cislo > 100000) return "Neplatná cena";
    return [cistyNazov, cistyPopis, cislo.toFixed(2)];
}

app.get("/api/admin/sluzby", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    try {
        const [sluzby] = await db.query("SELECT id, nazov, popis, cena, aktivna, odtah FROM sluzby ORDER BY aktivna DESC, nazov");
        res.json(sluzby);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Nova sluzba (POST) alebo uprava existujucej (PATCH)
async function ulozSluzbu(req, res) {
    const hodnoty = udajeSluzby(req.body);
    if (typeof hodnoty === "string") {
        return res.status(400).json({ sprava: hodnoty });
    }
    try {
        if (req.params.id === undefined) {
            await db.execute("INSERT INTO sluzby (nazov, popis, cena) VALUES (?, ?, ?)", hodnoty);
            return res.status(201).json({ sprava: "Služba bola pridaná" });
        }
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return res.status(400).json({ sprava: "Neplatná služba" });
        }
        // Sluzbu nemazeme (su na nu stare objednavky), iba ju skryjeme
        const [vysledok] = await db.execute(
            "UPDATE sluzby SET nazov = ?, popis = ?, cena = ?, aktivna = ? WHERE id = ?",
            [...hodnoty, req.body.aktivna ? 1 : 0, id]
        );
        if (vysledok.affectedRows === 0) {
            return res.status(404).json({ sprava: "Služba neexistuje" });
        }
        res.json({ sprava: "Služba bola uložená" });
    } catch (chyba) {
        if (chyba.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ sprava: "Služba s týmto názvom už existuje" });
        }
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
}
app.post("/api/admin/sluzby", vyzadujPrihlasenie, vyzadujAdmina, ulozSluzbu);
app.patch("/api/admin/sluzby/:id", vyzadujPrihlasenie, vyzadujAdmina, ulozSluzbu);

// ---------- Admin: otvaracie hodiny a volne dni ----------

app.put("/api/admin/hodiny/:den", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    const den = Number(req.params.den);
    const { otvorene, od, po } = req.body || {};
    const odHod = Number(od);
    const doHod = Number(po);
    if (!Number.isInteger(den) || den < 1 || den > 7) {
        return res.status(400).json({ sprava: "Neplatný deň" });
    }
    if (!Number.isInteger(odHod) || !Number.isInteger(doHod) || odHod < 0 || doHod > 24 || odHod >= doHod) {
        return res.status(400).json({ sprava: "Začiatok musí byť skôr ako koniec (celé hodiny 0 – 24)" });
    }
    try {
        await db.execute(
            "UPDATE otvaracie_hodiny SET otvorene = ?, od_hod = ?, do_hod = ? WHERE den = ?",
            [otvorene ? 1 : 0, odHod, doHod, den]
        );
        res.json({ sprava: "Otváracie hodiny boli uložené" });
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Zoznam volnych dni; ku kazdemu dopocitame najblizsi datum
app.get("/api/admin/volne-dni", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    try {
        const [dni] = await db.query(
            "SELECT id, popis, DATE_FORMAT(datum, '%Y-%m-%d') AS datum, mesiac_den, posun_velka_noc FROM volne_dni"
        );
        const dnes = new Date().toLocaleDateString("sv-SE"); // RRRR-MM-DD
        const rok = Number(dnes.slice(0, 4));
        for (const d of dni) {
            if (d.datum) {
                d.typ = "raz";
                d.najblizsi = d.datum;
                continue;
            }
            d.typ = d.mesiac_den ? "rocne" : "velkanoc";
            for (const r of [rok, rok + 1, rok + 2, rok + 3, rok + 4]) {
                const datum = d.mesiac_den
                    ? `${r}-${d.mesiac_den}`
                    : new Date(velkaNoc(r) + d.posun_velka_noc * 86400000).toISOString().slice(0, 10);
                if (datum >= dnes && platnyDatum(datum)) {
                    d.najblizsi = datum;
                    break;
                }
            }
        }
        dni.sort((a, b) => String(a.najblizsi).localeCompare(String(b.najblizsi)));
        res.json(dni);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

app.post("/api/admin/volne-dni", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    const { popis, typ, datum, posun } = req.body || {};
    const cistyPopis = typeof popis === "string" ? popis.trim() : "";
    if (cistyPopis.length < 2 || cistyPopis.length > 100) {
        return res.status(400).json({ sprava: "Popis musí mať 2 až 100 znakov" });
    }
    // vyplni sa prave jeden z troch stlpcov
    let hodnoty;
    if (typ === "raz" && platnyDatum(datum)) {
        hodnoty = [cistyPopis, datum, null, null];
    } else if (typ === "rocne" && platnyDatum(datum)) {
        hodnoty = [cistyPopis, null, datum.slice(5), null];
    } else if (typ === "velkanoc" && posun !== "" && Number.isInteger(Number(posun)) && Math.abs(Number(posun)) <= 70) {
        hodnoty = [cistyPopis, null, null, Number(posun)];
    } else {
        return res.status(400).json({ sprava: "Vyplňte dátum alebo posun od Veľkej noci (-70 až 70)" });
    }
    try {
        await db.execute("INSERT INTO volne_dni (popis, datum, mesiac_den, posun_velka_noc) VALUES (?, ?, ?, ?)", hodnoty);
        // Uz dohodnute terminy nerusime, iba na ne admina upozornime
        let upozornenie = "";
        if (typ === "raz") {
            const [[{ pocet }]] = await db.execute(
                "SELECT COUNT(*) AS pocet FROM objednavky WHERE DATE(obsadeny_termin) = ? AND stav = 'nova'",
                [datum]
            );
            if (pocet > 0) upozornenie = `. Pozor: na tento deň už sú objednávky (${pocet})`;
        }
        res.status(201).json({ sprava: `Voľný deň bol pridaný${upozornenie}` });
    } catch (chyba) {
        if (chyba.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ sprava: "Tento voľný deň už v zozname je" });
        }
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

app.delete("/api/admin/volne-dni/:id", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
        return res.status(400).json({ sprava: "Neplatný záznam" });
    }
    try {
        const [vysledok] = await db.execute("DELETE FROM volne_dni WHERE id = ?", [id]);
        if (vysledok.affectedRows === 0) {
            return res.status(404).json({ sprava: "Záznam neexistuje" });
        }
        res.json({ sprava: "Voľný deň bol odstránený" });
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Admin: poslednych 30 e-mailov zakaznikom
app.get("/api/admin/emaily", vyzadujPrihlasenie, vyzadujAdmina, async (req, res) => {
    try {
        const [emaily] = await db.query(
            "SELECT DATE_FORMAT(vytvoreny, '%Y-%m-%d %H:%i') AS kedy, prijemca, predmet, text, stav FROM emaily ORDER BY id DESC LIMIT 30"
        );
        res.json(emaily);
    } catch (chyba) {
        console.error(chyba);
        res.status(500).json({ sprava: "Chyba databázy" });
    }
});

// Neznama adresa
app.use((req, res) => {
    if (req.path.startsWith("/api/")) {
        return res.status(404).json({ sprava: "Neznáma adresa" });
    }
    res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
});

// Ostatne chyby (napr. pokazeny JSON): pouzivatel nevidi detaily servera
app.use((chyba, req, res, next) => {
    console.error(chyba);
    res.status(chyba.status || 500).json({ sprava: "Neplatná požiadavka" });
});

app.listen(PORT, () => console.log(`Server bezi na http://localhost:${PORT}`));
