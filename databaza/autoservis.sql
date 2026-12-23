-- Databaza pre autoservis
-- Testovacie ucty (len na skusanie):
--   admin:     admin@autoservis.test   heslo: Admin123!
--   zakaznici: robert@example.com, eva@example.com, peter@example.com, anastasia@example.com   heslo: Zakaznik123!

CREATE DATABASE IF NOT EXISTS autoservis
  CHARACTER SET utf8mb4 COLLATE utf8mb4_slovak_ci;
USE autoservis;

-- 1. Pouzivatelia: zakaznici aj admin (mechanik)
CREATE TABLE pouzivatelia (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  meno        VARCHAR(100) NOT NULL,
  email       VARCHAR(150) NOT NULL UNIQUE,
  heslo_hash  VARCHAR(255) NOT NULL,
  rola        ENUM('zakaznik', 'admin') NOT NULL DEFAULT 'zakaznik',
  vytvoreny   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Auta: kazde auto patri jednemu pouzivatelovi (1:N)
CREATE TABLE auta (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  pouzivatel_id   INT NOT NULL,
  spz             VARCHAR(10) NOT NULL,
  znacka          VARCHAR(50) NOT NULL,
  model           VARCHAR(50) NOT NULL,
  rok             SMALLINT NOT NULL,
  vyradene        TINYINT(1) NOT NULL DEFAULT 0, -- zakaznik auto odstranil (napr. predal), historia ostava
  -- UNIQUE plati iba pre aktivne auta, takze novy majitel moze zaregistrovat tu istu SPZ
  aktivna_spz     VARCHAR(10) AS (IF(vyradene, NULL, spz)) PERSISTENT,
  UNIQUE KEY jedna_spz (aktivna_spz),
  FOREIGN KEY (pouzivatel_id) REFERENCES pouzivatelia(id)
) ENGINE=InnoDB;

-- 3. Sluzby: cennik autoservisu
CREATE TABLE sluzby (
  id      INT AUTO_INCREMENT PRIMARY KEY,
  nazov   VARCHAR(100) NOT NULL UNIQUE,
  popis   VARCHAR(255) NOT NULL,
  cena    DECIMAL(8,2) NOT NULL CHECK (cena >= 0),
  aktivna TINYINT(1) NOT NULL DEFAULT 1, -- 0 = uz ju neponukame, historia ostane
  odtah   TINYINT(1) NOT NULL DEFAULT 0  -- 1 = objednavka bez terminu
) ENGINE=InnoDB;

-- 4. Objednavky: jedno auto moze mat viac objednavok (1:N)
CREATE TABLE objednavky (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  auto_id         INT NOT NULL,
  termin          DATETIME NULL, -- kedy zakaznik privezie auto
  stav            ENUM('nova', 'v_praci', 'hotova', 'zrusena') NOT NULL DEFAULT 'nova',
  popis_problemu  VARCHAR(500) NOT NULL,
  vytvorena       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- zrusena objednavka termin uvolni; UNIQUE nedovoli dve auta na jeden termin
  obsadeny_termin DATETIME AS (IF(stav = 'zrusena', NULL, termin)) PERSISTENT,
  UNIQUE KEY jeden_termin (obsadeny_termin),
  FOREIGN KEY (auto_id) REFERENCES auta(id)
) ENGINE=InnoDB;

-- 5. Vazobna tabulka: M:N medzi objednavkami a sluzbami
CREATE TABLE objednavka_sluzby (
  objednavka_id   INT NOT NULL,
  sluzba_id       INT NOT NULL,
  cena            DECIMAL(8,2) NOT NULL CHECK (cena >= 0), -- cena v case objednania
  PRIMARY KEY (objednavka_id, sluzba_id),
  FOREIGN KEY (objednavka_id) REFERENCES objednavky(id) ON DELETE CASCADE,
  FOREIGN KEY (sluzba_id) REFERENCES sluzby(id)
) ENGINE=InnoDB;

-- 6. Otvaracie hodiny pre kazdy den v tyzdni (1 = pondelok, 7 = nedela)
CREATE TABLE otvaracie_hodiny (
  den       TINYINT PRIMARY KEY CHECK (den BETWEEN 1 AND 7),
  otvorene  TINYINT(1) NOT NULL,
  od_hod    TINYINT NOT NULL,
  do_hod    TINYINT NOT NULL,
  CHECK (od_hod >= 0 AND do_hod <= 24 AND od_hod < do_hod)
) ENGINE=InnoDB;

-- 7. Volne dni: jednorazovy datum, kazdorocny den alebo posun od Velkej noci
CREATE TABLE volne_dni (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  popis            VARCHAR(100) NOT NULL,
  datum            DATE NULL UNIQUE,      -- napr. dovolenka
  mesiac_den       CHAR(5) NULL UNIQUE,   -- 'MM-DD', opakuje sa kazdy rok
  posun_velka_noc  SMALLINT NULL UNIQUE,  -- pohyblivy sviatok: -2 = Velky piatok
  CHECK ((datum IS NOT NULL) + (mesiac_den IS NOT NULL) + (posun_velka_noc IS NOT NULL) = 1)
) ENGINE=InnoDB;

-- 8. E-maily zakaznikom o zmene stavu objednavky
CREATE TABLE emaily (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  objednavka_id  INT NOT NULL,
  prijemca       VARCHAR(150) NOT NULL,
  predmet        VARCHAR(200) NOT NULL,
  text           VARCHAR(1000) NOT NULL,
  stav           ENUM('ulozeny', 'odoslany', 'chyba') NOT NULL DEFAULT 'ulozeny',
  vytvoreny      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (objednavka_id) REFERENCES objednavky(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Testovacie data
INSERT INTO pouzivatelia (id, meno, email, heslo_hash, rola) VALUES
(1, 'Admin Servisu',  'admin@autoservis.test', '$2b$10$HHCQSAeQG/zSQOe4Z4eANePgaraJxt0p.oGPVT9YeHSE1QwbZN/YG', 'admin'),
(2, 'Robert Novák',   'robert@example.com', '$2b$10$n8ynN02i2jguYXeCrcypj.sg5qzd64sP/HOT.a1856gbgmYTkl8eq', 'zakaznik'),
(3, 'Eva Kováčová',   'eva@example.com',   '$2b$10$36L1OK/mM2/6tpiFP3QDDe35g2QXfXVqC2JQO6UPNXSI8AAb8Z7MW', 'zakaznik'),
(4, 'Peter Horváth',  'peter@example.com', '$2b$10$l1VOyMOqe22EJNFkVRqMaOY2T4h/rnfSemCIdqfC.6exaW8YnKa12', 'zakaznik'),
(5, 'Antybura Anastasiia', 'anastasia@example.com', '$2b$10$Rg6SNm8R9yMiJKnUkwM/2OmLOtUpGjMUtcbQu4hxo5BVSx/EwZavS', 'zakaznik');

INSERT INTO auta (id, pouzivatel_id, spz, znacka, model, rok) VALUES
(1, 2, 'BA123AB', 'Škoda',      'Octavia', 2018),
(2, 2, 'BA456CD', 'Volkswagen', 'Golf',    2015),
(3, 3, 'TT789EF', 'Kia',        'Ceed',    2020),
(4, 4, 'NR321GH', 'Toyota',     'Yaris',   2012),
(5, 5, 'BA738MK', 'Land Rover', 'Range Rover', 2026),
(6, 5, 'DI111VA', 'BMW',        'X5',      2015);

INSERT INTO sluzby (id, nazov, popis, cena) VALUES
(1, 'Výmena oleja',         'Motorový olej a olejový filter',       59.90),
(2, 'Výmena bŕzd',          'Predné brzdové platničky a kotúče',   149.00),
(3, 'Prezutie pneumatík',   'Prezutie a vyváženie štyroch kolies',  35.00),
(4, 'Diagnostika',          'Načítanie chýb z riadiacej jednotky',  25.00),
(5, 'Servis klimatizácie',  'Kontrola a doplnenie chladiva',        55.00),
(6, 'Geometria kolies',     'Meranie a nastavenie geometrie',       40.00),
(7, 'Odťahová služba',      'Odvoz nepojazdného auta do servisu, miesto napíšte do popisu', 80.00),
(8, 'Výmena tlmičov',       'Výmena predných alebo zadných tlmičov',             120.00),
(9, 'Oprava prevodovky',    'Kontrola a oprava prevodovky a spojky',             250.00);

INSERT INTO objednavky (id, auto_id, termin, stav, popis_problemu, vytvorena) VALUES
(1, 1, '2026-11-12 09:00:00', 'hotova',  'Pravidelný servis',                  '2026-11-10 09:00:00'),
(2, 2, '2026-12-16 08:00:00', 'v_praci', 'Pískajú brzdy',                      '2026-12-15 10:30:00'),
(3, 3, '2026-12-28 10:00:00', 'nova',    'Svieti kontrolka motora',            '2026-12-20 14:15:00'),
(4, 4, '2026-12-28 13:00:00', 'nova',    'Prezutie na zimné pneumatiky',       '2026-12-21 08:45:00'),
(5, 1, '2026-12-02 10:00:00', 'zrusena', 'Klimatizácia slabo chladí',          '2026-12-01 16:00:00'),
(6, 5, '2027-01-14 11:00:00', 'zrusena', 'Klimatizácia zapácha',               '2026-12-23 00:53:20'),
(7, 6, '2026-12-29 08:00:00', 'nova',    'Tupé klopanie v zavesení kolies na výmoľoch', '2026-12-23 16:06:24'),
(8, 6, NULL,                  'nova',    'Auto sa nedá naštartovať. Miesto: parkovisko na Račianskej ulici, Bratislava, tel. 0900 000 000', '2026-12-23 16:10:31');

INSERT INTO objednavka_sluzby (objednavka_id, sluzba_id, cena) VALUES
(1, 1, 59.90),
(1, 3, 35.00),
(2, 2, 149.00),
(2, 6, 40.00),
(3, 4, 25.00),
(4, 3, 35.00),
(5, 5, 55.00),
(6, 5, 55.00),
(7, 8, 120.00),
(8, 7, 80.00);

UPDATE sluzby SET odtah = 1 WHERE id = 7;

INSERT INTO otvaracie_hodiny (den, otvorene, od_hod, do_hod) VALUES
(1, 1, 8, 16), (2, 1, 8, 16), (3, 1, 8, 16), (4, 1, 8, 16), (5, 1, 8, 16),
(6, 0, 8, 12), (7, 0, 8, 12);

INSERT INTO volne_dni (popis, mesiac_den) VALUES
('Deň vzniku Slovenskej republiky', '01-01'),
('Zjavenie Pána', '01-06'),
('Sviatok práce', '05-01'),
('Deň víťazstva nad fašizmom', '05-08'),
('Sviatok svätého Cyrila a Metoda', '07-05'),
('Výročie SNP', '08-29'),
('Sedembolestná Panna Mária', '09-15'),
('Sviatok všetkých svätých', '11-01'),
('Štedrý deň', '12-24'),
('Prvý sviatok vianočný', '12-25'),
('Druhý sviatok vianočný', '12-26');

INSERT INTO volne_dni (popis, posun_velka_noc) VALUES
('Veľký piatok', -2),
('Veľkonočný pondelok', 1);
