// Pripojenie k databaze (XAMPP: pouzivatel root bez hesla)
const mysql = require("mysql2/promise");

const db = mysql.createPool({
    host: "localhost",
    user: "root",
    password: "",
    database: "autoservis",
    charset: "utf8mb4"
});

module.exports = db;
