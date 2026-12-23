const formular = document.getElementById("formular");
const sprava = document.getElementById("sprava");

formular.addEventListener("submit", async (udalost) => {
    udalost.preventDefault(); // stranka sa nema sama obnovit

    const udaje = Object.fromEntries(new FormData(formular)); // { meno, email, heslo }

    try {
        const odpoved = await fetch("/api/registracia", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(udaje)
        });
        const vysledok = await odpoved.json();
        sprava.textContent = vysledok.sprava;
        if (odpoved.ok) formular.reset();
    } catch (chyba) {
        sprava.textContent = "Server neodpovedá.";
    }
});
