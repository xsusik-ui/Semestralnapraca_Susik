// E-mail zakaznikovi, ked admin zmeni stav objednavky.
// Kazda sprava sa zapise do tabulky emaily. Naozaj sa odosle iba vtedy,
// ked existuje subor mail.json s udajmi postoveho servera (polia: host, port, user, pass, from).
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const db = require("./db");

let nastavenie = null;
let doprava = null;
const subor = path.join(__dirname, "mail.json");
if (fs.existsSync(subor)) {
    try {
        nastavenie = JSON.parse(fs.readFileSync(subor, "utf8"));
        doprava = nodemailer.createTransport({
            host: nastavenie.host,
            port: nastavenie.port,
            secure: nastavenie.port === 465, // 465 = sifrovane od zaciatku, 587 = STARTTLS
            auth: { user: nastavenie.user, pass: nastavenie.pass },
            connectionTimeout: 10000
        });
    } catch (chyba) {
        console.error("mail.json sa neda precitat:", chyba.message);
    }
}

const TEXTY = {
    nova: "je znova zaradená medzi nové",
    v_praci: "je práve v práci",
    hotova: "je hotová, auto si môžete vyzdvihnúť",
    zrusena: "bola zrušená"
};

async function oznamZmenuStavu(objednavkaId, stav) {
    const [riadky] = await db.execute(
        `SELECT p.meno, p.email, a.znacka, a.model, a.spz
         FROM objednavky o
         JOIN auta a ON a.id = o.auto_id
         JOIN pouzivatelia p ON p.id = a.pouzivatel_id
         WHERE o.id = ?`,
        [objednavkaId]
    );
    const o = riadky[0];
    if (!o) return;

    const predmet = `Autoservis: objednávka č. ${objednavkaId}`;
    const text = `Dobrý deň, ${o.meno},\n\nvaša objednávka č. ${objednavkaId} pre auto ${o.znacka} ${o.model} (${o.spz}) ${TEXTY[stav]}.\n\nAutoservis`;
    const [zapis] = await db.execute(
        "INSERT INTO emaily (objednavka_id, prijemca, predmet, text) VALUES (?, ?, ?, ?)",
        [objednavkaId, o.email, predmet, text]
    );
    if (!doprava) return; // bez mail.json ostane sprava iba ulozena

    // Posielame bez cakania, aby admin necakal na postovy server
    doprava.sendMail({ from: nastavenie.from || nastavenie.user, to: { name: o.meno, address: o.email }, subject: predmet, text })
        .then(() => "odoslany", (chyba) => {
            console.error("E-mail sa nepodarilo odoslať:", chyba.message);
            return "chyba";
        })
        .then((vysledok) => db.execute("UPDATE emaily SET stav = ? WHERE id = ?", [vysledok, zapis.insertId]))
        .catch((chyba) => console.error(chyba));
}

module.exports = { oznamZmenuStavu };
