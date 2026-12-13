-- ==========================================================
-- FinDesk - MySQL database (MySQL 8.0.16+ recommended)
--
-- NOTE: this database is NOT connected to the website. The
-- browser version stores demo data in LocalStorage. To use this
-- database you need a backend (see README.md, "Connecting MySQL").
--
-- Run:  mysql -u root -p < database/findesk.sql
-- Safe to re-run: it drops and recreates the tables.
-- ==========================================================

CREATE DATABASE IF NOT EXISTS findesk
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE findesk;

DROP VIEW IF EXISTS quotation_status_view;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS activities;
DROP TABLE IF EXISTS quotation_items;
DROP TABLE IF EXISTS quotations;
DROP TABLE IF EXISTS request_services;
DROP TABLE IF EXISTS service_requests;
DROP TABLE IF EXISTS services;
DROP TABLE IF EXISTS clients;
DROP TABLE IF EXISTS users;

-- ---------- 1. users ----------
CREATE TABLE users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(80)  NOT NULL,
  email         VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,          -- store a bcrypt/argon2 hash, never a plain password
  role          ENUM('admin','staff') NOT NULL DEFAULT 'staff',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------- 2. clients ----------
CREATE TABLE clients (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_code   VARCHAR(10)  NOT NULL UNIQUE,   -- e.g. CL-001 (shown in the website)
  full_name     VARCHAR(80)  NOT NULL,
  email         VARCHAR(120) NOT NULL UNIQUE,
  phone         VARCHAR(25)  NOT NULL,
  company_name  VARCHAR(80)  NOT NULL,
  address       VARCHAR(200) NOT NULL,
  registered_at DATE NOT NULL,
  INDEX idx_clients_name (full_name),
  INDEX idx_clients_company (company_name)
) ENGINE=InnoDB;

-- ---------- 3. services ----------
CREATE TABLE services (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  service_code VARCHAR(10)  NOT NULL UNIQUE,    -- e.g. SV-001
  name         VARCHAR(60)  NOT NULL UNIQUE,
  description  VARCHAR(200) NOT NULL,
  price        DECIMAL(10,2) NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT chk_services_price CHECK (price > 0),
  INDEX idx_services_active (is_active)
) ENGINE=InnoDB;

-- ---------- 4. service_requests ----------
CREATE TABLE service_requests (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_code VARCHAR(10) NOT NULL UNIQUE,     -- e.g. RQ-001
  client_id    INT UNSIGNED NOT NULL,
  description  TEXT NOT NULL,
  priority     ENUM('Low','Medium','High') NOT NULL DEFAULT 'Medium',
  status       ENUM('New','Under Review','Quotation Sent','Approved','Rejected','Completed')
               NOT NULL DEFAULT 'New',
  created_at   DATE NOT NULL,
  CONSTRAINT fk_requests_client FOREIGN KEY (client_id)
    REFERENCES clients(id) ON DELETE CASCADE,   -- deleting a client deletes their requests
  INDEX idx_requests_status (status),
  INDEX idx_requests_client (client_id),
  INDEX idx_requests_created (created_at)
) ENGINE=InnoDB;

-- ---------- 5. request_services (many-to-many) ----------
CREATE TABLE request_services (
  request_id INT UNSIGNED NOT NULL,
  service_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (request_id, service_id),
  CONSTRAINT fk_reqserv_request FOREIGN KEY (request_id)
    REFERENCES service_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_reqserv_service FOREIGN KEY (service_id)
    REFERENCES services(id) ON DELETE RESTRICT  -- a used service cannot be deleted
) ENGINE=InnoDB;

-- ---------- 6. quotations ----------
-- "expired" is not stored: see quotation_status_view below.
CREATE TABLE quotations (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quotation_number VARCHAR(20) NOT NULL UNIQUE, -- e.g. QT-2026-0001
  client_id        INT UNSIGNED NOT NULL,
  request_id       INT UNSIGNED NULL,           -- optional link to the request
  issue_date       DATE NOT NULL,
  valid_until      DATE NOT NULL,
  discount_percent DECIMAL(5,2)  NOT NULL DEFAULT 0,
  subtotal         DECIMAL(12,2) NOT NULL,
  discount_amount  DECIMAL(12,2) NOT NULL DEFAULT 0,
  total_amount     DECIMAL(12,2) NOT NULL,
  status           ENUM('draft','sent','approved','rejected') NOT NULL DEFAULT 'draft',
  created_at       DATE NOT NULL,
  CONSTRAINT fk_quotations_client FOREIGN KEY (client_id)
    REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_quotations_request FOREIGN KEY (request_id)
    REFERENCES service_requests(id) ON DELETE SET NULL,
  CONSTRAINT chk_quotations_discount CHECK (discount_percent BETWEEN 0 AND 100),
  CONSTRAINT chk_quotations_dates CHECK (valid_until >= issue_date),
  INDEX idx_quotations_status (status),
  INDEX idx_quotations_client (client_id),
  INDEX idx_quotations_issue (issue_date)
) ENGINE=InnoDB;

-- ---------- 7. quotation_items ----------
-- name and price are copied from the service at quoting time,
-- so later price changes do not alter old quotations.
CREATE TABLE quotation_items (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quotation_id INT UNSIGNED NOT NULL,
  service_id   INT UNSIGNED NULL,
  service_name VARCHAR(60)   NOT NULL,
  unit_price   DECIMAL(10,2) NOT NULL,
  CONSTRAINT fk_items_quotation FOREIGN KEY (quotation_id)
    REFERENCES quotations(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_service FOREIGN KEY (service_id)
    REFERENCES services(id) ON DELETE SET NULL,
  INDEX idx_items_quotation (quotation_id)
) ENGINE=InnoDB;

-- ---------- 8. activities ----------
CREATE TABLE activities (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  activity_type VARCHAR(30)  NOT NULL,          -- client_added, request_status, ...
  message       VARCHAR(255) NOT NULL,
  client_id     INT UNSIGNED NULL,
  user_id       INT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_activities_client FOREIGN KEY (client_id)
    REFERENCES clients(id) ON DELETE SET NULL,
  CONSTRAINT fk_activities_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_activities_created (created_at),
  INDEX idx_activities_client (client_id)
) ENGINE=InnoDB;

-- ---------- 9. notifications ----------
CREATE TABLE notifications (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  level      ENUM('info','warning','danger') NOT NULL DEFAULT 'info',
  message    VARCHAR(255) NOT NULL,
  link       VARCHAR(100) NULL,
  is_read    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_notifications_user_read (user_id, is_read)
) ENGINE=InnoDB;

-- ---------- View: quotation status including "expired" ----------
CREATE VIEW quotation_status_view AS
SELECT q.*,
  CASE
    WHEN q.status IN ('draft','sent') AND q.valid_until < CURDATE() THEN 'expired'
    ELSE q.status
  END AS display_status
FROM quotations q;

-- ==========================================================
-- SAMPLE DATA (fictional). Dates are relative to today.
-- ==========================================================

-- Placeholder hashes only. A real backend must generate bcrypt/argon2 hashes.
INSERT INTO users (id, full_name, email, password_hash, role) VALUES
  (1, 'Admin User',   'admin@findesk.demo', 'REPLACE_WITH_REAL_PASSWORD_HASH', 'admin'),
  (2, 'Staff Member', 'staff@findesk.demo', 'REPLACE_WITH_REAL_PASSWORD_HASH', 'staff');

INSERT INTO clients (id, client_code, full_name, email, phone, company_name, address, registered_at) VALUES
  (1, 'CL-001', 'Ayesha Khan',    'ayesha.khan@brightpath.example', '+92 300 1234501', 'BrightPath Traders', 'Office 12, Clifton Block 5, Karachi',      CURDATE() - INTERVAL 210 DAY),
  (2, 'CL-002', 'Hamza Siddiqui', 'hamza@nexora.example',           '+92 301 1234502', 'Nexora Logistics',   'Plot 8, Korangi Industrial Area, Karachi', CURDATE() - INTERVAL 180 DAY),
  (3, 'CL-003', 'Sana Malik',     'sana.malik@greenleaf.example',   '+92 302 1234503', 'GreenLeaf Organics', 'Street 14, DHA Phase 6, Karachi',          CURDATE() - INTERVAL 140 DAY),
  (4, 'CL-004', 'Bilal Ahmed',    'bilal@harborview.example',       '+92 303 1234504', 'HarborView Clinic',  'Block 13-D, Gulshan-e-Iqbal, Karachi',     CURDATE() - INTERVAL 95 DAY),
  (5, 'CL-005', 'Fatima Zahra',   'fatima@craftnest.example',       '+92 304 1234505', 'CraftNest Studio',   'Shop 5, Saddar, Karachi',                  CURDATE() - INTERVAL 60 DAY),
  (6, 'CL-006', 'Usman Raza',     'usman@riverstone.example',       '+92 305 1234506', 'Riverstone Builders','House 21, PECHS Block 2, Karachi',         CURDATE() - INTERVAL 25 DAY);

INSERT INTO services (id, service_code, name, description, price, is_active) VALUES
  (1, 'SV-001', 'Website Development',   'Custom responsive business website with contact forms.',  85000, TRUE),
  (2, 'SV-002', 'IT Support',            'Monthly on-site and remote IT support.',                  25000, TRUE),
  (3, 'SV-003', 'Email Hosting',         'Business email with a custom domain, per year.',          12000, TRUE),
  (4, 'SV-004', 'Business Consultation', 'Strategy and process review session.',                   18000, TRUE),
  (5, 'SV-005', 'Software Setup',        'Installation and configuration of business software.',    30000, TRUE),
  (6, 'SV-006', 'Data Backup Solution',  'Scheduled cloud backups with monthly restore tests.',     15000, FALSE);

INSERT INTO service_requests (id, request_code, client_id, description, priority, status, created_at) VALUES
  (1, 'RQ-001', 1, 'Needs a company website with branded email.',                  'High',   'Quotation Sent', CURDATE() - INTERVAL 40 DAY),
  (2, 'RQ-002', 2, 'Monthly IT support for the warehouse office.',                 'Medium', 'Approved',       CURDATE() - INTERVAL 35 DAY),
  (3, 'RQ-003', 3, 'Review the ordering process and set up inventory software.',   'Medium', 'Completed',      CURDATE() - INTERVAL 28 DAY),
  (4, 'RQ-004', 4, 'Secure email and support for clinic staff.',                   'High',   'Under Review',   CURDATE() - INTERVAL 12 DAY),
  (5, 'RQ-005', 5, 'Portfolio website for the studio.',                            'Medium', 'New',            CURDATE() - INTERVAL 9 DAY),
  (6, 'RQ-006', 6, 'Consultation on project tracking workflow.',                   'Low',    'New',            CURDATE() - INTERVAL 3 DAY),
  (7, 'RQ-007', 1, 'Accounting software installation.',                            'Medium', 'Rejected',       CURDATE() - INTERVAL 20 DAY),
  (8, 'RQ-008', 2, 'Customer tracking website plus planning session.',             'High',   'Quotation Sent', CURDATE() - INTERVAL 6 DAY);

INSERT INTO request_services (request_id, service_id) VALUES
  (1,1),(1,3),(2,2),(3,4),(3,5),(4,3),(4,2),(5,1),(6,4),(7,5),(8,1),(8,4);

INSERT INTO quotations
  (id, quotation_number, client_id, request_id, issue_date, valid_until, discount_percent, subtotal, discount_amount, total_amount, status, created_at) VALUES
  (1, 'QT-2026-0001', 3, 3,    CURDATE() - INTERVAL 135 DAY, CURDATE() - INTERVAL 105 DAY,  5,  48000, 2400,  45600, 'approved', CURDATE() - INTERVAL 135 DAY),
  (2, 'QT-2026-0002', 2, 2,    CURDATE() - INTERVAL 100 DAY, CURDATE() - INTERVAL 70 DAY,   0,  25000,    0,  25000, 'approved', CURDATE() - INTERVAL 100 DAY),
  (3, 'QT-2026-0003', 4, NULL, CURDATE() - INTERVAL 75 DAY,  CURDATE() - INTERVAL 45 DAY,  10,  30000, 3000,  27000, 'approved', CURDATE() - INTERVAL 75 DAY),
  (4, 'QT-2026-0004', 4, NULL, CURDATE() - INTERVAL 60 DAY,  CURDATE() - INTERVAL 30 DAY,   0,  25000,    0,  25000, 'sent',     CURDATE() - INTERVAL 60 DAY),
  (5, 'QT-2026-0005', 2, NULL, CURDATE() - INTERVAL 33 DAY,  CURDATE() - INTERVAL 3 DAY,    0,  37000,    0,  37000, 'approved', CURDATE() - INTERVAL 33 DAY),
  (6, 'QT-2026-0006', 1, 1,    CURDATE() - INTERVAL 27 DAY,  CURDATE() + INTERVAL 3 DAY,    0,  97000,    0,  97000, 'sent',     CURDATE() - INTERVAL 27 DAY),
  (7, 'QT-2026-0007', 1, 7,    CURDATE() - INTERVAL 22 DAY,  CURDATE() + INTERVAL 8 DAY,    0,  30000,    0,  30000, 'rejected', CURDATE() - INTERVAL 22 DAY),
  (8, 'QT-2026-0008', 2, 8,    CURDATE() - INTERVAL 5 DAY,   CURDATE() + INTERVAL 25 DAY,   5, 103000, 5150,  97850, 'sent',     CURDATE() - INTERVAL 5 DAY),
  (9, 'QT-2026-0009', 6, 6,    CURDATE() - INTERVAL 2 DAY,   CURDATE() + INTERVAL 12 DAY,   0,  18000,    0,  18000, 'draft',    CURDATE() - INTERVAL 2 DAY);

INSERT INTO quotation_items (quotation_id, service_id, service_name, unit_price) VALUES
  (1,5,'Software Setup',30000),       (1,4,'Business Consultation',18000),
  (2,2,'IT Support',25000),
  (3,3,'Email Hosting',12000),        (3,4,'Business Consultation',18000),
  (4,2,'IT Support',25000),
  (5,2,'IT Support',25000),           (5,3,'Email Hosting',12000),
  (6,1,'Website Development',85000),  (6,3,'Email Hosting',12000),
  (7,5,'Software Setup',30000),
  (8,1,'Website Development',85000),  (8,4,'Business Consultation',18000),
  (9,4,'Business Consultation',18000);

INSERT INTO activities (activity_type, message, client_id, user_id, created_at) VALUES
  ('quotation_generated', 'Quotation QT-2026-0009 generated for Usman Raza',  6, 1, NOW() - INTERVAL 2 DAY),
  ('request_created',     'Service request RQ-006 created for Usman Raza',    6, 2, NOW() - INTERVAL 3 DAY),
  ('quotation_generated', 'Quotation QT-2026-0008 generated for Hamza Siddiqui', 2, 1, NOW() - INTERVAL 5 DAY),
  ('request_created',     'Service request RQ-008 created for Hamza Siddiqui', 2, 2, NOW() - INTERVAL 6 DAY),
  ('request_status',      'Request RQ-004 status changed to Under Review',    4, 1, NOW() - INTERVAL 12 DAY),
  ('client_added',        'Client Usman Raza added',                          6, 2, NOW() - INTERVAL 25 DAY),
  ('client_added',        'Client Fatima Zahra added',                        5, 1, NOW() - INTERVAL 60 DAY);

INSERT INTO notifications (user_id, level, message, link, is_read) VALUES
  (1, 'danger',  'Overdue: RQ-005 from Fatima Zahra has waited 9 days.', 'requests.html',   FALSE),
  (1, 'warning', 'Quotation QT-2026-0006 expires in 3 days.',            'quotations.html', FALSE),
  (1, 'info',    '3 requests awaiting action.',                          'requests.html',   FALSE);

-- ---------- Example queries ----------
-- Monthly approved revenue:
--   SELECT DATE_FORMAT(issue_date,'%Y-%m') AS month, SUM(total_amount) AS revenue
--   FROM quotations WHERE status = 'approved' GROUP BY month ORDER BY month;
-- Requests with client and services:
--   SELECT r.request_code, c.full_name, GROUP_CONCAT(s.name SEPARATOR ', ') AS services
--   FROM service_requests r JOIN clients c ON c.id = r.client_id
--   JOIN request_services rs ON rs.request_id = r.id JOIN services s ON s.id = rs.service_id
--   GROUP BY r.id;