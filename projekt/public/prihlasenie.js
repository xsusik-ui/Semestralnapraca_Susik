const formular = document.getElementById("formular");
const sprava = document.getElementById("sprava");

formular.addEventListener("submit", async (udalost) => {
    udalost.preventDefault();

    try {
        const odpoved = await fetch("/api/prihlasenie", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(new FormData(formular)))
        });
        const vysledok = await odpoved.json();

        if (odpoved.ok) {
            location.href = "index.html"; // po prihlaseni na hlavnu stranku
        } else {
            sprava.textContent = vysledok.sprava;
        }
    } catch (chyba) {
        sprava.textContent = "Server neodpovedá.";
    }
});
