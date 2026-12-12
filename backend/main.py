import os
import uuid
from typing import Optional, List, Dict, Literal
import copy
import json
import re
from datetime import date, datetime, timedelta, timezone

import secrets
import threading
import time
from urllib.parse import quote

from fastapi import FastAPI, Header, HTTPException, Depends, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, EmailStr, Field
from dotenv import load_dotenv

from sqlalchemy import bindparam, create_engine, text
from sqlalchemy.orm import sessionmaker, Session

import bcrypt
import jwt  # PyJWT

# ─────────────────────────────────────────────
# Config
# ─────────────────────────────────────────────
if os.path.exists(".env.local"):
    load_dotenv(dotenv_path=".env.local")
else:
    load_dotenv(dotenv_path="../.env.local")

DATABASE_URL = os.getenv("DATABASE_URL")
JWT_SECRET   = os.getenv("JWT_SECRET")
JWT_ALGO     = "HS256"
JWT_HOURS    = 8
# Google OAuth client ID used by the login page. Google ID tokens must be issued
# for this client, or they are rejected.
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID") or os.getenv("NEXT_PUBLIC_GOOGLE_CLIENT_ID")
# Comma-separated browser origins allowed to call the API directly.
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
# Old default password that was seeded for admin@socd.gov.ph. Replaced on startup.
LEGACY_ADMIN_PASSWORD = "Admin123!"
# Maintenance mode: while true, only SuperAdmin accounts can sign in or use the API.
MAINTENANCE_MODE = os.getenv("MAINTENANCE_MODE", "").strip().lower() in ("1", "true", "yes")
# Optional shared secret between the website and the API. When set, the website
# passes the visitor's IP address, which the API then trusts for rate limiting.
INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY") or None
# The interactive API docs (/docs) are off unless this is set.
ENABLE_API_DOCS = os.getenv("ENABLE_API_DOCS", "").strip().lower() in ("1", "true", "yes")
# Largest request body the API accepts (bulk imports are well under this).
MAX_BODY_BYTES = 2 * 1024 * 1024

if not DATABASE_URL:
    raise ValueError("Missing DATABASE_URL in environment")
if not JWT_SECRET:
    raise ValueError("Missing JWT_SECRET in environment")
if len(JWT_SECRET) < 32:
    print("WARNING: JWT_SECRET is shorter than 32 characters. Replace it with a long random value "
          "(for example: python -c \"import secrets; print(secrets.token_urlsafe(48))\").", flush=True)

# Automatically normalize any MySQL dialect scheme to mysql+pymysql://
if "://" in DATABASE_URL:
    scheme, rest = DATABASE_URL.split("://", 1)
    if scheme in ("mysql", "mysql+mysqlconnector", "mysql+mysqldb", "mysql+mariadbconnector"):
        DATABASE_URL = f"mysql+pymysql://{rest}"

# Ensure a database name is specified (prevent defaulting to MySQL internal 'sys' database)
from urllib.parse import urlparse, urlunparse
parsed = urlparse(DATABASE_URL)
if not parsed.path or parsed.path in ("/", "/sys"):
    parsed = parsed._replace(path="/test")
    DATABASE_URL = urlunparse(parsed)

connect_args = {}
if "tidbcloud.com" in DATABASE_URL:
    import ssl
    ctx = ssl.create_default_context()
    connect_args["ssl"] = ctx

engine = create_engine(
    DATABASE_URL,
    pool_size=10,
    max_overflow=20,
    pool_recycle=1800,
    pool_pre_ping=True,
    connect_args=connect_args,
)
SessionLocal = sessionmaker(bind=engine)


app = FastAPI(
    title="SOCD Portal FastAPI Backend",
    version="2.0.0",
    docs_url="/docs" if ENABLE_API_DOCS else None,
    redoc_url=None,
    openapi_url="/openapi.json" if ENABLE_API_DOCS else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,  # the API uses bearer tokens, not cookies
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
}

@app.middleware("http")
async def guard_requests(request: Request, call_next):
    """Rejects oversized bodies and adds security headers to every response."""
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > MAX_BODY_BYTES:
        return JSONResponse(status_code=413, content={"detail": "The request is too large."})
    response = await call_next(request)
    for name, value in SECURITY_HEADERS.items():
        response.headers.setdefault(name, value)
    return response

@app.exception_handler(RequestValidationError)
async def readable_validation_error(request: Request, exc: RequestValidationError):
    """One readable sentence instead of Pydantic's error list, so forms can show it."""
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", []) if p not in ("body", "query", "path"))
    message = first.get("msg", "Invalid input.")
    return JSONResponse(status_code=422, content={"detail": f"{field}: {message}" if field else message})

@app.exception_handler(Exception)
async def hide_internal_errors(request: Request, exc: Exception):
    """Unexpected errors are logged here and reported to the browser without details."""
    import traceback
    traceback.print_exc()
    return JSONResponse(status_code=500, content={"detail": "Something went wrong on the server. Please try again."})

def server_error(message: str, exc: Exception) -> HTTPException:
    """Logs the real error; the browser only gets the plain message."""
    print(f"{message}: {exc!r}", flush=True)
    return HTTPException(status_code=500, detail=message)

@app.on_event("startup")
def init_db():
    """Create all application tables if not existing, and seed default SuperAdmin."""
    try:
        with SessionLocal() as db:
            # 1. Create tables
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS personnel (
                    id CHAR(36) NOT NULL PRIMARY KEY,
                    name VARCHAR(255) NOT NULL,
                    role VARCHAR(255) NOT NULL,
                    unit VARCHAR(255) NOT NULL,
                    office VARCHAR(255) NOT NULL,
                    portal_role VARCHAR(32) NULL,
                    email VARCHAR(255) NOT NULL UNIQUE,
                    password_hash VARCHAR(255) NULL,
                    local_ext VARCHAR(64) NULL,
                    status VARCHAR(32) NOT NULL DEFAULT 'in-office',
                    photo_url TEXT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS paps (
                    id CHAR(36) NOT NULL PRIMARY KEY,
                    name VARCHAR(255) NOT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS pap_monitoring (
                    id CHAR(36) NOT NULL PRIMARY KEY,
                    pap_id CHAR(36) NOT NULL,
                    activity_type VARCHAR(32) NOT NULL,
                    quarter VARCHAR(8) NULL,
                    month VARCHAR(32) NULL,
                    output_deliverable TEXT NOT NULL,
                    deadline DATE NOT NULL,
                    response_rate_fillable BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (pap_id) REFERENCES paps(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS pap_submissions (
                    id                CHAR(36)      NOT NULL PRIMARY KEY,
                    pap_monitoring_id CHAR(36)      NOT NULL,
                    office            VARCHAR(100)  NOT NULL,
                    actual_submission DATE          NULL,
                    pso_remarks       TEXT          NULL,
                    response_rate     DECIMAL(5,2)  NULL,
                    rsso_remarks      TEXT          NULL,
                    created_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE KEY uq_submission (pap_monitoring_id, office),
                    FOREIGN KEY (pap_monitoring_id) REFERENCES pap_monitoring(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS pap_focal_persons (
                    pap_id       CHAR(36)     NOT NULL,
                    office       VARCHAR(100) NOT NULL,
                    focal_id     CHAR(36)     NULL,
                    alternate_id CHAR(36)     NULL,
                    updated_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    PRIMARY KEY (pap_id, office),
                    FOREIGN KEY (pap_id) REFERENCES paps(id) ON DELETE CASCADE,
                    FOREIGN KEY (focal_id) REFERENCES personnel(id) ON DELETE SET NULL,
                    FOREIGN KEY (alternate_id) REFERENCES personnel(id) ON DELETE SET NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS leave_requests (
                    id CHAR(36) NOT NULL PRIMARY KEY,
                    staff_id CHAR(36) NOT NULL,
                    start_date DATE NOT NULL,
                    end_date DATE NOT NULL,
                    leave_type VARCHAR(64) NOT NULL,
                    notes TEXT NULL,
                    status VARCHAR(32) NOT NULL DEFAULT 'pending',
                    approver_id CHAR(36) NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (staff_id) REFERENCES personnel(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS links (
                    id CHAR(36) NOT NULL PRIMARY KEY,
                    label VARCHAR(255) NOT NULL,
                    url TEXT NOT NULL,
                    category VARCHAR(128) NOT NULL,
                    description TEXT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS announcements (
                    id          CHAR(36)      NOT NULL PRIMARY KEY,
                    title       VARCHAR(200)  NOT NULL,
                    body        TEXT          NOT NULL,
                    audience    VARCHAR(500)  NOT NULL DEFAULT 'ALL',
                    link_url    VARCHAR(1000) NULL,
                    pinned      BOOLEAN       NOT NULL DEFAULT FALSE,
                    created_by  CHAR(36)      NULL,
                    created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    FOREIGN KEY (created_by) REFERENCES personnel(id) ON DELETE SET NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS trainings (
                    id CHAR(36) NOT NULL PRIMARY KEY,
                    title VARCHAR(255) NOT NULL,
                    training_date DATE NOT NULL,
                    end_date DATE NULL,
                    mode VARCHAR(32) NOT NULL DEFAULT 'in-person',
                    venue VARCHAR(255) NULL,
                    organizer VARCHAR(255) NULL,
                    description TEXT NULL,
                    materials_url TEXT NULL,
                    created_by CHAR(36) NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS training_attendees (
                    training_id CHAR(36) NOT NULL,
                    staff_id CHAR(36) NOT NULL,
                    attended BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (training_id, staff_id),
                    FOREIGN KEY (training_id) REFERENCES trainings(id) ON DELETE CASCADE,
                    FOREIGN KEY (staff_id) REFERENCES personnel(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS audit_log (
                    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                    at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    actor_id CHAR(36) NULL,
                    actor_email VARCHAR(255) NULL,
                    action VARCHAR(64) NOT NULL,
                    target VARCHAR(255) NULL,
                    ip VARCHAR(64) NULL,
                    detail VARCHAR(1000) NULL,
                    INDEX idx_audit_action_at (action, at),
                    INDEX idx_audit_at (at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS revoked_tokens (
                    jti CHAR(32) NOT NULL PRIMARY KEY,
                    expires_at DATETIME NOT NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            # Rating settings per PAP year (JSON, see DEFAULT_RATING_SETTINGS), and the
            # year lock: a locked year's activities, dates and scores can't be changed.
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS rating_settings (
                    year        INT       NOT NULL PRIMARY KEY,
                    data        TEXT      NOT NULL,
                    locked      BOOLEAN   NOT NULL DEFAULT FALSE,
                    locked_by   CHAR(36)  NULL,
                    locked_at   DATETIME  NULL,
                    updated_by  CHAR(36)  NULL,
                    updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            # Field Awards Household rounds: one per PAP and period that has a tagged
            # Narrative Report or Data Files deliverable. Holds the round's weight and
            # survey domain (Provincial / Regional / National). Rows for periods that no
            # longer have tagged deliverables are kept but ignored.
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS pap_rounds (
                    pap_id      CHAR(36)     NOT NULL,
                    period      VARCHAR(32)  NOT NULL,
                    weight      DECIMAL(6,2) NULL,
                    domain      VARCHAR(16)  NULL,
                    updated_by  CHAR(36)     NULL,
                    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    PRIMARY KEY (pap_id, period)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            # Workload per PAP, province and period: target samples and samples responded.
            # period is a month, Q1–Q4, "one-time", or "all" for a PAP whose workload is the
            # same every period (then responded still sits on each period's row).
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS pap_workload (
                    pap_id      CHAR(36)     NOT NULL,
                    office      VARCHAR(64)  NOT NULL,
                    period      VARCHAR(32)  NOT NULL,
                    workload    INT          NULL,
                    responded   INT          NULL,
                    updated_by  CHAR(36)     NULL,
                    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    PRIMARY KEY (pap_id, office, period)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            # Change history: one row per changed field, for tracing who changed what.
            # office NULL = a change to the PAP itself (e.g. a due date), seen in every province.
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS pap_changes (
                    id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
                    at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    pap_id      CHAR(36)     NOT NULL,
                    office      VARCHAR(64)  NULL,
                    activity_id CHAR(36)     NULL,
                    subject     VARCHAR(500) NULL,
                    field       VARCHAR(64)  NOT NULL,
                    old_value   VARCHAR(500) NULL,
                    new_value   VARCHAR(500) NULL,
                    actor_id    CHAR(36)     NULL,
                    actor_name  VARCHAR(200) NULL,
                    INDEX idx_pap_changes (pap_id, at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            # One row per PAP year whose ratings RSSO has released to PSO accounts.
            # No row (or released = FALSE) means PSO accounts don't see that year's ratings.
            db.execute(text("""
                CREATE TABLE IF NOT EXISTS rating_release (
                    year        INT       NOT NULL PRIMARY KEY,
                    released    BOOLEAN   NOT NULL DEFAULT FALSE,
                    updated_by  CHAR(36)  NULL,
                    updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
            db.commit()

            # 3. Run safe column migrations for existing tables
            migrations = [
                ("personnel", "photo_url",    "ALTER TABLE personnel ADD COLUMN photo_url TEXT NULL"),
                ("personnel", "password_hash","ALTER TABLE personnel ADD COLUMN password_hash VARCHAR(255) NULL"),
                ("paps",      "service",      "ALTER TABLE paps ADD COLUMN service VARCHAR(100) NULL"),
                ("paps",      "year",         "ALTER TABLE paps ADD COLUMN year INT NULL"),
                # Tokens issued before this time are rejected (set on password change).
                ("personnel", "sessions_valid_after", "ALTER TABLE personnel ADD COLUMN sessions_valid_after DATETIME NULL"),
                # Which ratings an activity counts toward: IPCR, Field Awards (with one category), or both.
                ("pap_monitoring", "rate_ipcr",         "ALTER TABLE pap_monitoring ADD COLUMN rate_ipcr BOOLEAN NOT NULL DEFAULT FALSE"),
                ("pap_monitoring", "rate_field_awards", "ALTER TABLE pap_monitoring ADD COLUMN rate_field_awards BOOLEAN NOT NULL DEFAULT FALSE"),
                ("pap_monitoring", "fa_category",       "ALTER TABLE pap_monitoring ADD COLUMN fa_category VARCHAR(32) NULL"),
                # Due dates are a range: start_date to deadline (the end date). Actual dates likewise:
                # actual_start to actual_submission (the end date). Ratings use the end dates.
                ("pap_monitoring", "start_date",        "ALTER TABLE pap_monitoring ADD COLUMN start_date DATE NULL"),
                ("pap_submissions", "actual_start",     "ALTER TABLE pap_submissions ADD COLUMN actual_start DATE NULL"),
                # Order of deliverables within their period, set by dragging in PAP Configuration.
                ("pap_monitoring", "sort_order",        "ALTER TABLE pap_monitoring ADD COLUMN sort_order INT NULL"),
                # Field Awards Household output: "NR" (Narrative Report) or "DF" (Data Files).
                ("pap_monitoring", "fa_output",         "ALTER TABLE pap_monitoring ADD COLUMN fa_output VARCHAR(8) NULL"),
                # Listed for monitoring only (e.g. a training): never rated, by choice.
                ("pap_monitoring", "monitoring_only",   "ALTER TABLE pap_monitoring ADD COLUMN monitoring_only BOOLEAN NOT NULL DEFAULT FALSE"),
                # Workload settings per PAP: on/off, the same every period or set per period,
                # and what a sample is called (households, establishments, ...).
                ("paps", "workload_enabled", "ALTER TABLE paps ADD COLUMN workload_enabled BOOLEAN NOT NULL DEFAULT FALSE"),
                ("paps", "workload_uniform", "ALTER TABLE paps ADD COLUMN workload_uniform BOOLEAN NOT NULL DEFAULT TRUE"),
                ("paps", "sample_label",     "ALTER TABLE paps ADD COLUMN sample_label VARCHAR(40) NULL"),
                # The PAP's share of its province's Field Awards Household rating (the year's
                # PAP weights add up to 100). Rounds within a PAP count equally.
                ("paps", "fa_weight",        "ALTER TABLE paps ADD COLUMN fa_weight DECIMAL(6,2) NULL"),
                # Field Awards score inputs per province (step 7):
                # NR topics covered, as a JSON list of topic positions in Rating Settings.
                ("pap_submissions", "nr_topics",      "ALTER TABLE pap_submissions ADD COLUMN nr_topics VARCHAR(100) NULL"),
                # DF quality: % of samples with errors, or the number with errors (per Rating Settings).
                ("pap_submissions", "df_error_pct",   "ALTER TABLE pap_submissions ADD COLUMN df_error_pct DECIMAL(6,2) NULL"),
                ("pap_submissions", "df_error_count", "ALTER TABLE pap_submissions ADD COLUMN df_error_count INT NULL"),
                # Approved extension: lateness is counted from this date instead of the due end date.
                ("pap_submissions", "extension_date", "ALTER TABLE pap_submissions ADD COLUMN extension_date DATE NULL"),
                # Provinces and domains a PAP covers, as a JSON list (NULL = the five provinces).
                ("paps", "offices",          "ALTER TABLE paps ADD COLUMN offices VARCHAR(255) NULL"),
                # Field Awards Establishment: whether the PAP counts toward the category, and its
                # share of it (the included PAPs' weights add up to 100).
                ("paps", "est_included",     "ALTER TABLE paps ADD COLUMN est_included BOOLEAN NOT NULL DEFAULT FALSE"),
                ("paps", "est_weight",       "ALTER TABLE paps ADD COLUMN est_weight DECIMAL(6,2) NULL"),
                # A province's own due dates for one deliverable (RSSO), used instead of the
                # deliverable's regional due dates. NULL = the regional ones.
                ("pap_submissions", "due_start",      "ALTER TABLE pap_submissions ADD COLUMN due_start DATE NULL"),
                ("pap_submissions", "due_end",        "ALTER TABLE pap_submissions ADD COLUMN due_end DATE NULL"),
                # Establishment crops rubric inputs (RSSO): documents submitted ("all" | "half" |
                # "less"; NULL = all, the default once submitted) and standards met (JSON list of
                # positions; NULL = all met by default).
                ("pap_submissions", "est_quantity",   "ALTER TABLE pap_submissions ADD COLUMN est_quantity VARCHAR(8) NULL"),
                ("pap_submissions", "est_standards",  "ALTER TABLE pap_submissions ADD COLUMN est_standards VARCHAR(64) NULL"),
                # Counts per period beside the workload (Establishment E4): which count columns a
                # PAP uses (JSON list of COUNT_COLUMNS ids) and each period's counts (JSON {id: n}).
                ("paps", "count_columns",             "ALTER TABLE paps ADD COLUMN count_columns VARCHAR(255) NULL"),
                ("pap_workload", "counts",            "ALTER TABLE pap_workload ADD COLUMN counts VARCHAR(1000) NULL"),
                # Portal account of a personnel record (User Accounts): NULL = no account yet,
                # "active" or "deactivated". Records that existed before this column could all
                # sign in, so they become active accounts when it is added (see below).
                ("personnel", "account_status",     "ALTER TABLE personnel ADD COLUMN account_status VARCHAR(16) NULL"),
                ("personnel", "account_created_at", "ALTER TABLE personnel ADD COLUMN account_created_at DATETIME NULL"),
                # The person, apart from their account: "active", or "inactive" once they leave.
                ("personnel", "personnel_status",   "ALTER TABLE personnel ADD COLUMN personnel_status VARCHAR(16) NOT NULL DEFAULT 'active'"),
            ]
            # Run once, right after a column is first added.
            after_added = {
                ("personnel", "account_status"):
                    "UPDATE personnel SET account_status = 'active', account_created_at = created_at WHERE account_status IS NULL",
            }
            added = set()
            for table, column, ddl in migrations:
                exists = db.execute(text("""
                    SELECT COUNT(*) FROM information_schema.columns
                    WHERE table_schema = DATABASE()
                      AND table_name   = :table
                      AND column_name  = :column
                """), {"table": table, "column": column}).scalar()
                if not exists:
                    db.execute(text(ddl))
                    db.commit()
                    print(f"Migration applied: added {table}.{column}", flush=True)
                    added.add((table, column))
            # After all columns exist, since a fill may use a column added later in the list.
            for key, fill in after_added.items():
                if key in added:
                    db.execute(text(fill))
                    db.commit()
                    print(f"Migration applied: filled {key[0]}.{key[1]}", flush=True)

            # Columns that are no longer used. Dropping one erases what it held, for good.
            # pap_submissions.rating_quantity: the old Quantity rating, removed in Dec 2026
            # when the old ratings were retired for the Field Awards ratings.
            retired_columns = [("pap_submissions", "rating_quantity")]
            for table, column in retired_columns:
                exists = db.execute(text("""
                    SELECT COUNT(*) FROM information_schema.columns
                    WHERE table_schema = DATABASE()
                      AND table_name   = :table
                      AND column_name  = :column
                """), {"table": table, "column": column}).scalar()
                if exists:
                    db.execute(text(f"ALTER TABLE {table} DROP COLUMN {column}"))
                    db.commit()
                    print(f"Migration applied: dropped {table}.{column}", flush=True)

            # Fill in what older rows lack. Each runs only while such rows remain.
            # - A deliverable without a start date starts on its end date (deadline).
            # - A submission without an actual start date started on its end date.
            # - Deliverables without an order are numbered per PAP by deadline.
            filled = db.execute(text(
                "UPDATE pap_monitoring SET start_date = deadline WHERE start_date IS NULL AND deadline IS NOT NULL"
            )).rowcount
            filled += db.execute(text(
                "UPDATE pap_submissions SET actual_start = actual_submission "
                "WHERE actual_start IS NULL AND actual_submission IS NOT NULL"
            )).rowcount
            unordered = db.execute(text("SELECT COUNT(*) FROM pap_monitoring WHERE sort_order IS NULL")).scalar()
            if unordered:
                rows = db.execute(text(
                    "SELECT id, pap_id FROM pap_monitoring ORDER BY pap_id, sort_order IS NULL, sort_order, deadline, created_at, id"
                )).fetchall()
                position = {}
                for r in rows:
                    i = position.get(r.pap_id, 0)
                    db.execute(text("UPDATE pap_monitoring SET sort_order = :i WHERE id = :id"), {"i": i, "id": r.id})
                    position[r.pap_id] = i + 1
            db.commit()
            if filled or unordered:
                print(f"Migration applied: filled start dates and order ({filled} dates, {unordered} unordered)", flush=True)

            # Older code copied leave statuses into personnel.status and never reset them.
            # Status now follows approved leaves on the fly, so reset those leftovers: someone
            # whose stored status matches an approved leave that has already ended, with no
            # approved leave covering today, goes back to in-office.
            today_mnl = _manila_today()
            stale = db.execute(text("""
                SELECT DISTINCT p.id FROM personnel p
                JOIN leave_requests l ON l.staff_id = p.id AND l.status = 'approved' AND l.end_date < :today
                WHERE p.status IN ('on-leave', 'wfh', 'fieldwork')
                  AND p.status = CASE l.leave_type WHEN 'wfh' THEN 'wfh' WHEN 'fieldwork' THEN 'fieldwork' ELSE 'on-leave' END
                  AND NOT EXISTS (
                      SELECT 1 FROM leave_requests c
                      WHERE c.staff_id = p.id AND c.status = 'approved'
                        AND c.start_date <= :today AND c.end_date >= :today
                  )
            """), {"today": today_mnl}).fetchall()
            if stale:
                db.execute(
                    text("UPDATE personnel SET status = 'in-office' WHERE id IN :ids").bindparams(bindparam("ids", expanding=True)),
                    {"ids": [r.id for r in stale]},
                )
                db.commit()
                print(f"Reset {len(stale)} staff status(es) left over from ended leaves.", flush=True)

            # Housekeeping: drop expired token revocations and audit entries older than 2 years.
            db.execute(text("DELETE FROM revoked_tokens WHERE expires_at < UTC_TIMESTAMP()"))
            db.execute(text("DELETE FROM audit_log WHERE at < (UTC_TIMESTAMP() - INTERVAL 730 DAY)"))
            db.execute(text("DELETE FROM pap_changes WHERE at < (UTC_TIMESTAMP() - INTERVAL 1095 DAY)"))
            db.commit()

            # PAPs created before years existed belong to the year they were created.
            backfilled = db.execute(text("UPDATE paps SET year = YEAR(created_at) WHERE year IS NULL")).rowcount
            db.commit()
            if backfilled:
                print(f"Set the year on {backfilled} existing PAP(s) from their creation date.", flush=True)

            # 4. Ensure the SuperAdmin account exists, has the correct portal_role,
            #    and is not using the old published default password.
            initial_pw = os.getenv("ADMIN_INITIAL_PASSWORD")
            admin_row = db.execute(
                text("SELECT id, portal_role, password_hash FROM personnel WHERE email = 'admin@socd.gov.ph'")
            ).fetchone()
            if admin_row:
                if admin_row.portal_role != "SuperAdmin":
                    db.execute(text(
                        "UPDATE personnel SET portal_role = 'SuperAdmin', office = 'RSSO', unit = 'SOCD' WHERE email = 'admin@socd.gov.ph'"
                    ))
                    db.commit()
                    print("Fixed admin@socd.gov.ph -> portal_role set to SuperAdmin", flush=True)
                # One-time reset: set ADMIN_RESET_PASSWORD=true together with
                # ADMIN_INITIAL_PASSWORD, deploy, sign in, then remove ADMIN_RESET_PASSWORD.
                reset_requested = os.getenv("ADMIN_RESET_PASSWORD", "").strip().lower() in ("1", "true", "yes")
                if reset_requested:
                    if initial_pw:
                        db.execute(
                            text("UPDATE personnel SET password_hash = :h WHERE email = 'admin@socd.gov.ph'"),
                            {"h": hash_password(initial_pw)},
                        )
                        db.commit()
                        print("ADMIN_RESET_PASSWORD: admin password set to ADMIN_INITIAL_PASSWORD. Remove ADMIN_RESET_PASSWORD now.", flush=True)
                    else:
                        print("ADMIN_RESET_PASSWORD is set but ADMIN_INITIAL_PASSWORD is empty; nothing changed.", flush=True)
                elif admin_row.password_hash and check_password(LEGACY_ADMIN_PASSWORD, admin_row.password_hash):
                    new_pw = initial_pw or secrets.token_urlsafe(12)
                    db.execute(
                        text("UPDATE personnel SET password_hash = :h WHERE email = 'admin@socd.gov.ph'"),
                        {"h": hash_password(new_pw)},
                    )
                    db.commit()
                    if initial_pw:
                        print("Replaced the old default admin password with ADMIN_INITIAL_PASSWORD.", flush=True)
                    else:
                        print(f"Replaced the old default admin password. One-time password for admin@socd.gov.ph: {new_pw}", flush=True)
            else:
                # Seed the SuperAdmin account if it doesn't exist at all
                new_pw = initial_pw or secrets.token_urlsafe(12)
                db.execute(text("""
                    INSERT INTO personnel
                    (id, name, email, password_hash, role, unit, office, portal_role, status)
                    VALUES (:id, :name, :email, :password_hash, :role, :unit, :office, :portal_role, 'in-office')
                """), {
                    "id": str(uuid.uuid4()),
                    "name": "Super Admin",
                    "email": "admin@socd.gov.ph",
                    "password_hash": hash_password(new_pw),
                    "role": "Division Administrator",
                    "unit": "SOCD",
                    "office": "RSSO",
                    "portal_role": "SuperAdmin"
                })
                db.commit()
                if initial_pw:
                    print("Seeded SuperAdmin admin@socd.gov.ph with ADMIN_INITIAL_PASSWORD.", flush=True)
                else:
                    print(f"Seeded SuperAdmin admin@socd.gov.ph. One-time password: {new_pw}", flush=True)
            if initial_pw and password_problem(initial_pw, "admin@socd.gov.ph"):
                print("WARNING: ADMIN_INITIAL_PASSWORD is weak. Sign in as admin@socd.gov.ph and change the "
                      "password, then delete ADMIN_INITIAL_PASSWORD from the Render environment.", flush=True)

    except Exception as e:
        print(f"Startup DB init error: {e}", flush=True)
        import traceback
        traceback.print_exc()

@app.get("/")
def root():
    return {"status": "ok", "service": "SOCD Portal Backend API", "version": "2.0.0"}

@app.get("/health")
def health():
    return {"status": "healthy"}

@app.get("/api/health/db")
def health_db():
    """Reports only whether the database answers. No account details."""
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
        return {"status": "connected"}
    except Exception as e:
        print(f"DB health check failed: {e}")
        return {"status": "error"}

# ─────────────────────────────────────────────
# DB Dependency
# ─────────────────────────────────────────────
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# ─────────────────────────────────────────────
# Auth Helpers
# ─────────────────────────────────────────────
def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt(rounds=12)).decode()

def check_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode(), hashed.encode())
    except ValueError:
        return False

# Compared against when an account doesn't exist, so a wrong email takes as
# long to reject as a wrong password (no account discovery by timing).
_DUMMY_HASH = bcrypt.hashpw(b"not-a-real-password", bcrypt.gensalt(rounds=12)).decode()

PASSWORD_MIN_LENGTH = 10
PASSWORD_MAX_LENGTH = 128
_COMMON_PASSWORDS = {
    "admin123!", "admin123", "admin1234", "password", "password1", "password123", "p@ssw0rd",
    "qwerty123", "123456789", "1234567890", "welcome1", "welcome123", "letmein123",
    "changeme", "changeme123", "socd12345", "psa123456", "rsso11", "philippines",
}

def password_problem(pw: str, email: str = "") -> Optional[str]:
    """Why a new password is not acceptable, or None if it is."""
    if len(pw) < PASSWORD_MIN_LENGTH:
        return f"Use at least {PASSWORD_MIN_LENGTH} characters."
    if len(pw) > PASSWORD_MAX_LENGTH:
        return f"Use at most {PASSWORD_MAX_LENGTH} characters."
    lowered = pw.lower()
    if lowered in _COMMON_PASSWORDS or len(set(pw)) < 4:
        return "This password is too easy to guess. Choose another."
    local = email.split("@")[0].lower()
    if local and len(local) >= 4 and local in lowered:
        return "Don't use your email address in your password."
    return None

def create_token(email: str) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": email, "iat": int(now.timestamp()), "exp": now + timedelta(hours=JWT_HOURS),
         "jti": secrets.token_hex(16)},
        JWT_SECRET, algorithm=JWT_ALGO,
    )

def decode_claims(token: str) -> dict:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO], options={"require": ["sub", "exp"]})
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Your session has expired. Please sign in again.")
    if not payload.get("sub"):
        raise HTTPException(status_code=401, detail="Invalid token")
    return payload

def decode_token(token: str) -> str:
    return decode_claims(token)["sub"]

# ─────────────────────────────────────────────
# Audit log
# Every sign-in, failed sign-in and administrative change is recorded.
# SuperAdmin reads it at /api/audit-log (the portal's Activity log page).
# ─────────────────────────────────────────────
def client_ip(request: Optional[Request]) -> Optional[str]:
    """The visitor's IP address. Trusted from the website only when it sends INTERNAL_API_KEY;
    otherwise the address of whoever connected (the last X-Forwarded-For hop)."""
    if request is None:
        return None
    if INTERNAL_API_KEY and secrets.compare_digest(request.headers.get("x-internal-key", ""), INTERNAL_API_KEY):
        forwarded = request.headers.get("x-client-ip", "").strip()
        if forwarded:
            return forwarded[:64]
    hops = [h.strip() for h in request.headers.get("x-forwarded-for", "").split(",") if h.strip()]
    if hops:
        return hops[-1][:64]
    return request.client.host if request.client else None

def ip_is_trusted(request: Optional[Request]) -> bool:
    return bool(
        request is not None and INTERNAL_API_KEY
        and secrets.compare_digest(request.headers.get("x-internal-key", ""), INTERNAL_API_KEY)
        and request.headers.get("x-client-ip")
    )

def audit(db: Session, action: str, actor=None, target: Optional[str] = None,
          detail: Optional[str] = None, request: Optional[Request] = None,
          actor_email: Optional[str] = None) -> None:
    """Records one event. Never breaks the request it belongs to."""
    try:
        db.execute(text("""
            INSERT INTO audit_log (at, actor_id, actor_email, action, target, ip, detail)
            VALUES (:at, :actor_id, :actor_email, :action, :target, :ip, :detail)
        """), {
            "at": datetime.utcnow().replace(microsecond=0),  # UTC, whatever the DB session's time zone
            "actor_id": getattr(actor, "id", None),
            "actor_email": (getattr(actor, "email", None) or actor_email or None),
            "action": action[:64],
            "target": (target or None) and str(target)[:255],
            "ip": client_ip(request),
            "detail": (detail or None) and str(detail)[:1000],
        })
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"Audit log write failed for {action}: {e!r}", flush=True)

LEAVE_DECISIONS = ("approved", "denied")

def leave_status(leave_type: str) -> str:
    """The staff status an approved leave of this type puts someone in."""
    if leave_type == "wfh":
        return "wfh"
    if leave_type == "fieldwork":
        return "fieldwork"
    return "on-leave"

def statuses_from_leaves(db: Session, today: date) -> dict:
    """staff_id → status, for everyone with an approved leave covering today."""
    rows = db.execute(text("""
        SELECT staff_id, leave_type FROM leave_requests
        WHERE status = 'approved' AND start_date <= :today AND end_date >= :today
        ORDER BY start_date
    """), {"today": today}).fetchall()
    return {r.staff_id: leave_status(r.leave_type) for r in rows}

def effective_status(stored: Optional[str], from_leave: Optional[str]) -> str:
    """An approved leave covering today wins; otherwise the status set in the directory."""
    return from_leave or stored or "in-office"

def deliverable_state(deadline, actual_submission, today: date, due_soon_days: int = 30) -> str:
    """
    A deliverable's state for one office. Same rule as lib/deliverable.ts.
    Not submitted: upcoming → due_soon (within due_soon_days) → overdue (past the deadline).
    Submitted: on_time (on or before the deadline) or late.
    """
    deadline = _to_date(deadline)
    actual = _to_date(actual_submission) if actual_submission else None
    if actual:
        return "on_time" if actual <= deadline else "late"
    if deadline < today:
        return "overdue"
    if deadline <= today + timedelta(days=due_soon_days):
        return "due_soon"
    return "upcoming"

def public_person(row) -> dict:
    """Personnel row as a dict, without the password hash."""
    d = dict(row._mapping)
    d.pop("password_hash", None)
    return d

# ─────────────────────────────────────────────
# Sign-in rate limiting
# Counted from the audit log, so limits survive restarts.
# - 10 failures for one account in 15 minutes pause that account's sign-ins
#   (per account and IP when the website passes the visitor's IP).
# - 30 failures from one IP in 15 minutes, across any accounts, pause that IP.
# Google sign-in is not limited: Google has already verified the person.
# ─────────────────────────────────────────────
LOGIN_MAX_FAILURES = 10
LOGIN_MAX_FAILURES_PER_IP = 30
LOGIN_WINDOW_MINUTES = 15

def _login_key(email: str) -> str:
    return email.strip().lower()

def _check_login_allowed(db: Session, key: str, request: Optional[Request]) -> None:
    since = datetime.utcnow() - timedelta(minutes=LOGIN_WINDOW_MINUTES)
    trusted = ip_is_trusted(request)
    ip = client_ip(request)
    params = {"since": since, "email": key, "ip": ip}
    per_account = "SELECT COUNT(*) FROM audit_log WHERE action = 'login.failed' AND at >= :since AND actor_email = :email"
    if trusted:
        per_account += " AND ip = :ip"
    if db.execute(text(per_account), params).scalar() >= LOGIN_MAX_FAILURES:
        audit(db, "login.blocked", target=key, detail="too many failed attempts for this account",
              request=request, actor_email=key)
        raise HTTPException(status_code=429, detail="Too many failed sign-in attempts. Please wait 15 minutes and try again.")
    if trusted:
        from_ip = db.execute(text(
            "SELECT COUNT(*) FROM audit_log WHERE action = 'login.failed' AND at >= :since AND ip = :ip"
        ), params).scalar()
        if from_ip >= LOGIN_MAX_FAILURES_PER_IP:
            audit(db, "login.blocked", target=key, detail="too many failed attempts from this address",
                  request=request, actor_email=key)
            raise HTTPException(status_code=429, detail="Too many failed sign-in attempts. Please wait 15 minutes and try again.")

# ─────────────────────────────────────────────
# Auth Dependencies
# ─────────────────────────────────────────────
def verify_session(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid authentication token")
    claims = decode_claims(authorization.split(" ", 1)[1])
    jti = claims.get("jti")
    if jti and db.execute(text("SELECT 1 FROM revoked_tokens WHERE jti = :jti"), {"jti": jti}).fetchone():
        raise HTTPException(status_code=401, detail="You have signed out. Please sign in again.")
    row = db.execute(
        text("SELECT * FROM personnel WHERE email = :email"), {"email": claims["sub"]}
    ).fetchone()
    if not row:
        raise HTTPException(
            status_code=403,
            detail="Access Denied: You are not registered in the personnel directory. Please contact a SuperAdmin."
        )
    # Sessions started before the last password change are no longer valid.
    valid_after = getattr(row, "sessions_valid_after", None)
    issued = claims.get("iat")
    if valid_after and (issued is None or datetime.utcfromtimestamp(issued) < valid_after):
        raise HTTPException(status_code=401, detail="Your session has ended (password, role or account change). Please sign in again.")
    if not _account_active(row):
        raise HTTPException(status_code=403, detail=ACCOUNT_INACTIVE_MESSAGE)
    if MAINTENANCE_MODE and row.portal_role != "SuperAdmin":
        raise HTTPException(status_code=503, detail="The portal is down for maintenance. Please try again later.")
    return row

ACCOUNT_INACTIVE_MESSAGE = "This person has no active portal account. Ask a SuperAdmin or RSSO to provision or reactivate it."

def _account_active(row) -> bool:
    """Only active accounts can sign in. (A record read before the column existed counts as active.)"""
    return getattr(row, "account_status", "active") == "active"

# Heads of PSO offices: a PSO account whose position starts with one of these, so
# "Officer-in-Charge (Supervising Statistical Specialist)" counts too.
HEAD_POSITIONS = ("chief statistical specialist", "officer-in-charge")

def _is_office_head(user) -> bool:
    """A PSO account that heads its provincial office (by its position)."""
    if getattr(user, "portal_role", None) != "PSO":
        return False
    position = (getattr(user, "role", None) or "").strip().lower()
    return any(position.startswith(h) for h in HEAD_POSITIONS)

def _may_use_leave(user) -> bool:
    """The leave schedule is for SOCD (and SuperAdmin)."""
    return user.portal_role == "SuperAdmin" or (getattr(user, "office", None) or "") == "SOCD"

def verify_leave_user(user=Depends(verify_session)):
    if not _may_use_leave(user):
        raise HTTPException(status_code=403, detail="The leave schedule is for SOCD only.")
    return user

def verify_staff_manager(user=Depends(verify_session)):
    """SuperAdmin, RSSO, or the head of a PSO office (for their own office's staff)."""
    if user.portal_role in ("SuperAdmin", "RSSO") or _is_office_head(user):
        return user
    raise HTTPException(status_code=403, detail="Only RSSO, SuperAdmin or the head of an office can manage staff.")

def _guard_head_staff_change(user, office: str, target_row=None) -> None:
    """A head manages only their own office's PSO staff, never roles above PSO."""
    if user.portal_role in ("SuperAdmin", "RSSO"):
        return
    if office != user.office or (target_row is not None and target_row.office != user.office):
        raise HTTPException(status_code=403, detail="Heads of office can only manage their own office's staff.")
    if target_row is not None and target_row.portal_role not in (None, "PSO"):
        raise HTTPException(status_code=403, detail="Heads of office can only manage PSO accounts.")

def verify_superadmin(user=Depends(verify_session)):
    """Grants access to SuperAdmin or RSSO roles (RSSO manages the regional office)."""
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(
            status_code=403,
            detail="Permission denied: this needs a SuperAdmin or RSSO account."
        )
    return user

def verify_true_superadmin(user=Depends(verify_session)):
    """SuperAdmin only (not RSSO): audit log, backups."""
    if user.portal_role != "SuperAdmin":
        raise HTTPException(status_code=403, detail="Permission denied: this needs a SuperAdmin account.")
    return user

PORTAL_ROLES = ("SuperAdmin", "RSSO", "PSO")

def _clean_portal_role(value: Optional[str]) -> Optional[str]:
    if value is None or not str(value).strip():
        return None
    if value not in PORTAL_ROLES:
        raise HTTPException(status_code=400, detail="Portal role must be SuperAdmin, RSSO, PSO or none.")
    return value

def _guard_account_change(db: Session, user, target_row=None, new_role: Optional[str] = None) -> None:
    """
    Privilege rules for changing accounts:
    - Only a SuperAdmin can give the SuperAdmin role.
    - Only a SuperAdmin can edit, delete or reset the password of a SuperAdmin account.
    - The last SuperAdmin account can't be demoted or deleted.
    """
    is_super = user.portal_role == "SuperAdmin"
    if new_role == "SuperAdmin" and not is_super:
        raise HTTPException(status_code=403, detail="Only a SuperAdmin can give the SuperAdmin role.")
    if target_row is not None and target_row.portal_role == "SuperAdmin":
        if not is_super:
            raise HTTPException(status_code=403, detail="Only a SuperAdmin can change a SuperAdmin account.")
        if new_role != "SuperAdmin":
            others = db.execute(text(
                "SELECT COUNT(*) FROM personnel WHERE portal_role = 'SuperAdmin' AND id <> :id"
            ), {"id": target_row.id}).scalar()
            if not others:
                raise HTTPException(status_code=400, detail="This is the last SuperAdmin account; it can't lose that role.")

# ─────────────────────────────────────────────
class GoogleLoginRequest(BaseModel):
    id_token: str

class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)

class SetPasswordRequest(BaseModel):
    email: EmailStr
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)

class ChangePasswordRequest(BaseModel):
    current_password: str = Field(max_length=PASSWORD_MAX_LENGTH)
    new_password: str = Field(max_length=PASSWORD_MAX_LENGTH)

class PersonnelBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    email: EmailStr
    role: str = Field(max_length=200)
    office: str = Field(min_length=1, max_length=100)
    local_ext: Optional[str] = Field(default=None, max_length=64)
    portal_role: Optional[str] = None

class StatusUpdate(BaseModel):
    status: str = Field(max_length=32)

class ActivityCreate(BaseModel):
    pap_id: str = Field(max_length=36)
    activity_type: str = Field(max_length=32)
    quarter: Optional[str] = Field(default=None, max_length=8)
    month: Optional[str] = Field(default=None, max_length=32)
    output_deliverable: str = Field(min_length=1, max_length=1000)
    start_date: Optional[date] = None   # required; checked in _insert_activity with a clear message
    deadline: date                      # the due end date
    response_rate_fillable: bool = False
    rate_ipcr: bool = False
    rate_field_awards: bool = False
    fa_category: Optional[str] = Field(default=None, max_length=32)
    fa_output: Optional[str] = Field(default=None, max_length=32)
    monitoring_only: bool = False

class ActivityPatch(BaseModel):
    # Activity template fields only (no per-province data)
    activity_type: Optional[str] = Field(default=None, max_length=32)
    quarter: Optional[str] = Field(default=None, max_length=8)
    month: Optional[str] = Field(default=None, max_length=32)
    output_deliverable: Optional[str] = Field(default=None, max_length=1000)
    start_date: Optional[date] = None
    deadline: Optional[date] = None
    response_rate_fillable: Optional[bool] = None
    rate_ipcr: Optional[bool] = None
    rate_field_awards: Optional[bool] = None
    fa_category: Optional[str] = Field(default=None, max_length=32)
    fa_output: Optional[str] = Field(default=None, max_length=32)   # "" clears it
    monitoring_only: Optional[bool] = None

class SubmissionUpsert(BaseModel):
    # Actual dates: start and end, sent together. YYYY-MM-DD, or "" to clear.
    actual_start: Optional[str] = Field(default=None, max_length=10)
    actual_submission: Optional[str] = Field(default=None, max_length=10)  # the actual end date
    pso_remarks: Optional[str] = Field(default=None, max_length=2000)
    response_rate: Optional[float] = Field(default=None, ge=0, le=100)
    rsso_remarks: Optional[str] = Field(default=None, max_length=2000)
    # Field Awards score inputs. Sent as null (not left out) to clear them.
    nr_topics: Optional[List[int]] = Field(default=None, max_length=20)      # positions of topics covered
    df_error_pct: Optional[float] = Field(default=None, ge=0, le=100)
    df_error_count: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    extension_date: Optional[str] = Field(default=None, max_length=10)      # YYYY-MM-DD, or "" to clear
    # This province's own due dates (RSSO). Sent together; "" for both goes back to the regional dates.
    due_start: Optional[str] = Field(default=None, max_length=10)
    due_end: Optional[str] = Field(default=None, max_length=10)
    # Establishment crops rubric (RSSO): documents submitted, and positions of standards met.
    # null = the default (all documents; all standards met).
    est_quantity: Optional[Literal["all", "half", "less"]] = None
    est_standards: Optional[List[int]] = Field(default=None, max_length=10)

class FocalAssignment(BaseModel):
    focal_id: Optional[str] = None
    alternate_id: Optional[str] = None

class ActivityOrder(BaseModel):
    """Every activity id of one PAP, in the new order."""
    ids: List[str] = Field(max_length=2000)

class LinkCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    url: str = Field(max_length=2000)
    category: str = Field(max_length=100)
    description: Optional[str] = Field(default=None, max_length=1000)

class LinkPatch(BaseModel):
    title: Optional[str] = None
    url: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None

LEAVE_TYPES = ("vacation", "sick", "emergency", "official-business", "wfh", "fieldwork")

class LeaveCreate(BaseModel):
    staff_id: str = Field(max_length=36)
    start_date: date
    end_date: date
    leave_type: str
    remarks: Optional[str] = Field(default=None, max_length=1000)

class LeaveStatusUpdate(BaseModel):
    status: str

TRAINING_MODES = ("in-person", "online", "hybrid")

class TrainingCreate(BaseModel):
    title: str = Field(max_length=255)
    training_date: date
    end_date: Optional[date] = None
    mode: str = "in-person"
    venue: Optional[str] = Field(default=None, max_length=500)
    organizer: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = Field(default=None, max_length=5000)
    materials_url: Optional[str] = Field(default=None, max_length=2000)

class AttendanceUpdate(BaseModel):
    attended: bool

class PapActivityTemplate(BaseModel):
    activity_type: str = Field(default="monthly", max_length=32)  # "monthly" | "quarterly" | "one-time"
    quarter: Optional[str] = Field(default=None, max_length=8)
    month: Optional[str] = Field(default=None, max_length=32)
    output_deliverable: str = Field(min_length=1, max_length=1000)
    start_date: Optional[date] = None   # required; checked in _insert_activity with a clear message
    deadline: date                      # the due end date
    response_rate_fillable: bool = False
    rate_ipcr: bool = False
    rate_field_awards: bool = False
    fa_category: Optional[str] = Field(default=None, max_length=32)
    fa_output: Optional[str] = Field(default=None, max_length=32)
    monitoring_only: bool = False
    # The round (PAP + period) this deliverable belongs to: its weight and survey domain.
    # Only for Field Awards Household NR/DF rows; blank leaves the round as it is.
    round_weight: Optional[float] = Field(default=None, ge=0, le=100)
    survey_domain: Optional[str] = Field(default=None, max_length=32)

class YearActivityRow(PapActivityTemplate):
    """One row of the whole-year import: an activity plus the name of the PAP it belongs to."""
    pap_name: str = Field(min_length=1, max_length=255)

class ActivityYearImport(BaseModel):
    year: int
    rows: List[YearActivityRow] = Field(max_length=5000)

class RatingReleaseUpdate(BaseModel):
    released: bool

class RoundUpdate(BaseModel):
    pap_id: str = Field(max_length=36)
    period: str = Field(max_length=32)
    weight: Optional[float] = Field(default=None, ge=0, le=100)
    domain: Optional[str] = Field(default=None, max_length=32)

class RoundsUpdate(BaseModel):
    rounds: List[RoundUpdate] = Field(max_length=2000)

class PapWeight(BaseModel):
    pap_id: str = Field(max_length=36)
    weight: Optional[float] = Field(default=None, ge=0, le=100)

class PapWeightsUpdate(BaseModel):
    paps: List[PapWeight] = Field(max_length=1000)

class EstWeight(BaseModel):
    pap_id: str = Field(max_length=36)
    included: bool = False
    weight: Optional[float] = Field(default=None, ge=0, le=100)

class EstWeightsUpdate(BaseModel):
    paps: List[EstWeight] = Field(max_length=1000)

class PapWorkloadSetting(BaseModel):
    pap_id: str = Field(max_length=36)
    enabled: bool
    uniform: bool = True
    sample_label: Optional[str] = Field(default=None, max_length=40)
    count_columns: Optional[List[str]] = Field(default=None, max_length=20)   # None: unchanged

class WorkloadSettingsUpdate(BaseModel):
    paps: List[PapWorkloadSetting] = Field(max_length=1000)

class WorkloadRow(BaseModel):
    period: str = Field(max_length=32)          # a period of the PAP, or "all" (uniform workload)
    workload: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    responded: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    # Count columns (COUNT_COLUMNS ids → whole numbers or null). None: unchanged.
    counts: Optional[Dict[str, Optional[int]]] = None

class WorkloadUpdate(BaseModel):
    rows: List[WorkloadRow] = Field(max_length=100)

# ─────────────────────────────────────────────
# Rating settings (per PAP year)
# Defaults follow the 2026 PSA Awards manual, Household-based surveys. RSSO and
# SuperAdmin change them on PAP Configuration → Rating Settings.
# ─────────────────────────────────────────────
DEFAULT_RATING_SETTINGS = {
    "general": {
        "day_count": "calendar",      # "calendar" | "working" (weekends and holidays skipped)
        "holidays": [],               # [{"date": "YYYY-MM-DD", "name": "..."}]
        "decimals": 2,
        "cap_100": True,
        # Multiply provincial ratings by the province class weight (PCW) as the PSA
        # awards matrix does. Off: ratings are each province's own score.
        "apply_pcw": False,
        # Each category's share of a province's overall Field Awards rating (total 100).
        "category_weights": {"Household": 100, "Agri": 0, "Establishment": 0, "Censuses": 0, "CBMS": 0},
        # Mid-year review: January to the end of this month. Year-end: the whole year.
        "midyear_end_month": 6,
        # Rounds still waiting for a score: "leave_out" of the average, or "zero" (missing parts score 0).
        "unfinished_rounds": "leave_out",
        # Most timeliness points for a submission after the original due date under an
        # approved extension; None = full points.
        "extension_cap": None,
    },
    "household": {
        "weights": {"tnr": 10, "qlnr": 20, "tdf": 20, "qldf": 50},
        # Points by days late: the first band whose max_days_late covers it; later than
        # every band → later_points; nothing submitted → not_submitted_points.
        "nr_timeliness": {
            "bands": [
                {"max_days_late": 0, "points": 5}, {"max_days_late": 1, "points": 4},
                {"max_days_late": 2, "points": 3}, {"max_days_late": 3, "points": 2},
            ],
            "later_points": 1, "not_submitted_points": 0,
        },
        "df_timeliness": {
            "bands": [
                {"max_days_late": 0, "points": 5}, {"max_days_late": 1, "points": 4},
                {"max_days_late": 2, "points": 3}, {"max_days_late": 3, "points": 2},
                {"max_days_late": 5, "points": 1},
            ],
            "later_points": 0, "not_submitted_points": 0,
        },
        "nr_topics": [
            "About training, enumeration, and supervision",
            "Problems encountered, issues, and concerns",
            "Recommendations and suggestions",
        ],
        # Points by how many topics are covered: index 0 = none, 1 = one, ...
        "topic_points": [0, 1, 3, 5],
        # Points by share of households with errors: first band whose max_pct covers it
        # (upper limits inclusive); above every band → above_points.
        "error_bands": [
            {"max_pct": 0, "points": 5}, {"max_pct": 5, "points": 4}, {"max_pct": 10, "points": 3},
            {"max_pct": 15, "points": 2}, {"max_pct": 20, "points": 1},
        ],
        "above_points": 0,
        "error_entry": "percent",     # "percent" | "count" (households with errors)
        "classes": [
            {"code": "XL", "name": "Extra Large", "multiplier": 1.2},
            {"code": "L", "name": "Large", "multiplier": 1.15},
            {"code": "M", "name": "Medium", "multiplier": 1.1},
            {"code": "S", "name": "Small", "multiplier": 1.05},
            {"code": "XS", "name": "Extra Small", "multiplier": 1.0},
        ],
        "province_class": {
            "Davao del Norte": "S", "Davao del Sur": "L", "Davao Oriental": "S",
            "Davao de Oro": "S", "Davao Occidental": "S",
        },
        "missing_output": "strict",   # "strict": a missing NR or DF scores 0 | "reweight"
    },
    # Field Awards Establishment, one scoring family at a time.
    "establishment": {
        # Crops rubric (RCSS:C, CrPS:E, PPS:E, CPS:E, MPCSRS:E): Timeliness 30 + Quantity 25 +
        # Quality 45 points. Timeliness bands use signed calendar days from the due date
        # (negative = early); the first band whose max_days the submission is within applies.
        "crops": {
            "timeliness": {
                "bands": [
                    {"max_days": -2, "points": 30},   # 2 or more days early
                    {"max_days": -1, "points": 25},   # 1 day early
                    {"max_days": 0, "points": 20},    # on the due date
                    {"max_days": 2, "points": 15},    # 1-2 days late
                ],
                "later_points": 10,                   # 3 or more days late
                "not_submitted_points": 0,
            },
            "quantity_points": {"all": 25, "half": 15, "less": 5},
            "standards": [
                "Correct computation",
                "Consistent units of measure",
                "Consistent reasons for data behaviour",
            ],
            # Points by number of standards met: index 0 = none ... last = all.
            "standard_points": [0, 15, 30, 45],
        },
        # Monthly questionnaires (MISSI, PPS): shares of the month's workload. Timeliness =
        # received by the cut-off, Quantity = received, Quality = good questionnaires. A PAP's
        # Timeliness and Quality are averaged over its months; Quantity uses the totals.
        "monthly": {"t_points": 35, "qn_points": 30, "ql_points": 35},
        # Multi-output rubric (LPS:E, LaPAD): each output scores Timeliness 30 + Quantity 20 +
        # Quality 50 points; a quarter's outputs make one round, weighted by output weight
        # (weights are re-scaled over the outputs the round has, so LaPAD's 90 counts as 100).
        "multi": {
            "timeliness": {
                "bands": [
                    {"max_days": -2, "points": 30},   # 2 or more days early
                    {"max_days": -1, "points": 25},   # 1 day early
                    {"max_days": 0, "points": 20},    # on the due date
                    {"max_days": 1, "points": 15},    # 1 day late
                ],
                "later_points": 10,                   # 2 or more days late
                "not_submitted_points": 0,
            },
            "quantity_points": {"all": 20, "half": 10, "less": 5},
            "standards": [
                "Correct computation",
                "Consistent units of measure",
                "Consistent reasons for data behaviour",
            ],
            "standard_points": [0, 15, 30, 50],
            # Output weights (%) per family; codes are fixed (they are the deliverable tags).
            "outputs": {
                "LPS": [{"code": c, "name": n, "weight": w} for c, n, w in (
                    ("DF", "Data Files", 15), ("PSW", "PSW-E", 10), ("EDRW", "EDRW", 25),
                    ("LPF", "Provincial LPFPAS", 25), ("FMF", "FMF", 10),
                    ("NR", "Provincial Narrative Report", 10), ("AUX", "Summary Report of Auxiliary Info", 5))],
                "LPD": [{"code": c, "name": n, "weight": w} for c, n, w in (
                    ("DF", "Data Files", 20), ("OT", "Output Tables", 20), ("EDRW", "EDRW", 30), ("FMF", "FMF", 20))],
            },
        },
    },
    # Who may edit each input, besides SuperAdmin (who always may).
    "permissions": {
        # head: the head of a PSO office, for their own province, even where PSO is off.
        "actual_dates": {"pso": True, "head": True, "rsso": False},
        "nr_topics": {"pso": False, "head": False, "rsso": True},
        "error_rate": {"pso": True, "head": True, "rsso": True},
        "extension": {"pso": False, "head": False, "rsso": True},
        "workload": {"pso": True, "head": True, "rsso": True},
        "est_quantity": {"pso": False, "head": False, "rsso": True},
        "est_standards": {"pso": False, "head": False, "rsso": True},
    },
}
PERMISSION_LABELS = {
    "actual_dates": "actual start/end dates",
    "nr_topics": "narrative report topics",
    "error_rate": "data file error rates",
    "extension": "approved extension dates",
    "workload": "workload, samples responded and counts",
    "est_quantity": "documents submitted (Establishment)",
    "est_standards": "standards met (Establishment)",
}

class TimelinessBand(BaseModel):
    max_days_late: int = Field(ge=0, le=365)
    points: float = Field(ge=0, le=5)

class TimelinessScale(BaseModel):
    bands: List[TimelinessBand] = Field(min_length=1, max_length=10)
    later_points: float = Field(ge=0, le=5)
    not_submitted_points: float = Field(ge=0, le=5)

class ErrorBand(BaseModel):
    max_pct: float = Field(ge=0, le=100)
    points: float = Field(ge=0, le=5)

class ProvinceClass(BaseModel):
    code: str = Field(min_length=1, max_length=4)
    name: str = Field(min_length=1, max_length=40)
    multiplier: float = Field(ge=0.5, le=2)

_Date = date  # the field below is named "date"; this keeps its type unambiguous

class Holiday(BaseModel):
    date: _Date
    name: str = Field(default="", max_length=100)

class GeneralSettings(BaseModel):
    day_count: Literal["calendar", "working"]
    holidays: List[Holiday] = Field(max_length=100)
    decimals: int = Field(ge=0, le=4)
    cap_100: bool
    apply_pcw: bool = False
    category_weights: Dict[str, float] = Field(default_factory=lambda: {"Household": 100})
    midyear_end_month: int = Field(default=6, ge=1, le=11)
    unfinished_rounds: Literal["leave_out", "zero"] = "leave_out"
    extension_cap: Optional[float] = Field(default=None, ge=0, le=5)

class RatingWeights(BaseModel):
    tnr: float = Field(ge=0, le=100)
    qlnr: float = Field(ge=0, le=100)
    tdf: float = Field(ge=0, le=100)
    qldf: float = Field(ge=0, le=100)

class HouseholdSettings(BaseModel):
    weights: RatingWeights
    nr_timeliness: TimelinessScale
    df_timeliness: TimelinessScale
    nr_topics: List[str] = Field(min_length=1, max_length=10)
    topic_points: List[float]
    error_bands: List[ErrorBand] = Field(min_length=1, max_length=10)
    above_points: float = Field(ge=0, le=5)
    error_entry: Literal["percent", "count"]
    classes: List[ProvinceClass] = Field(min_length=1, max_length=10)
    province_class: Dict[str, str]
    missing_output: Literal["strict", "reweight"]

class SignedDaysBand(BaseModel):
    max_days: int = Field(ge=-60, le=365)    # days from the due date; negative = early
    points: float = Field(ge=0, le=100)

class CropsTimeliness(BaseModel):
    bands: List[SignedDaysBand] = Field(min_length=1, max_length=10)
    later_points: float = Field(ge=0, le=100)
    not_submitted_points: float = Field(ge=0, le=100)

class CropsQuantity(BaseModel):
    all: float = Field(ge=0, le=100)
    half: float = Field(ge=0, le=100)
    less: float = Field(ge=0, le=100)

class CropsSettings(BaseModel):
    timeliness: CropsTimeliness
    quantity_points: CropsQuantity
    standards: List[str] = Field(min_length=1, max_length=5)
    standard_points: List[float]

class MultiOutput(BaseModel):
    code: str = Field(max_length=8)
    name: str = Field(max_length=100)
    weight: float = Field(ge=0, le=100)

class MultiSettings(CropsSettings):
    outputs: Dict[str, List[MultiOutput]]

class MonthlySettings(BaseModel):
    t_points: float = Field(ge=0, le=100)
    qn_points: float = Field(ge=0, le=100)
    ql_points: float = Field(ge=0, le=100)

class EstablishmentSettings(BaseModel):
    crops: CropsSettings
    multi: Optional[MultiSettings] = None   # left out by older pages: defaults kept
    monthly: Optional[MonthlySettings] = None

class RolePermission(BaseModel):
    pso: bool
    rsso: bool
    head: bool = False

class RatingSettingsBody(BaseModel):
    general: GeneralSettings
    household: HouseholdSettings
    establishment: Optional[EstablishmentSettings] = None   # left out by older pages: defaults kept
    permissions: Dict[str, RolePermission]

class YearLockUpdate(BaseModel):
    locked: bool

def _merge_settings(stored: dict) -> dict:
    """Stored settings on top of the defaults, so keys added later get default values."""
    merged = copy.deepcopy(DEFAULT_RATING_SETTINGS)
    for section, values in (stored or {}).items():
        if section in merged and isinstance(values, dict) and isinstance(merged[section], dict):
            if section == "permissions":
                # Per input, so a column added later (e.g. head) keeps its default.
                for key, perm in values.items():
                    if isinstance(perm, dict):
                        merged[section].setdefault(key, {}).update(perm)
            elif section == "establishment":
                # Per scoring family, so a family added later keeps its defaults.
                for family, conf in values.items():
                    if isinstance(conf, dict) and isinstance(merged[section].get(family), dict):
                        merged[section][family].update(conf)
            else:
                merged[section].update(values)
    return merged

def _check_rating_settings(body: RatingSettingsBody) -> dict:
    """Checks what Pydantic can't (sums, order, references) and returns plain data."""
    h = body.household
    w = h.weights
    cw = body.general.category_weights
    if any(k not in FA_CATEGORIES for k in cw) or any(v < 0 or v > 100 for v in cw.values()):
        raise HTTPException(status_code=400, detail="Unknown category or weight out of range.")
    if abs(sum(cw.values()) - 100) > 0.001:
        raise HTTPException(status_code=400, detail="The category weights must add up to 100.")
    if abs(w.tnr + w.qlnr + w.tdf + w.qldf - 100) > 0.001:
        raise HTTPException(status_code=400, detail="The four component weights must add up to 100.")
    for label, scale in (("Narrative report timeliness", h.nr_timeliness), ("Data files timeliness", h.df_timeliness)):
        days = [b.max_days_late for b in scale.bands]
        if days != sorted(set(days)):
            raise HTTPException(status_code=400, detail=f"{label}: list the bands from fewest to most days late, each different.")
    pcts = [b.max_pct for b in h.error_bands]
    if pcts != sorted(set(pcts)):
        raise HTTPException(status_code=400, detail="Error-rate bands: list them from lowest to highest, each different.")
    topics = [t.strip() for t in h.nr_topics]
    if any(not t for t in topics) or any(len(t) > 200 for t in topics):
        raise HTTPException(status_code=400, detail="Each narrative report topic needs a name of up to 200 characters.")
    if len(h.topic_points) != len(topics) + 1 or any(not (0 <= p <= 5) for p in h.topic_points):
        raise HTTPException(status_code=400, detail="Give points from 0 to 5 for each number of topics covered, from none to all.")
    codes = [c.code.strip().upper() for c in h.classes]
    if len(codes) != len(set(codes)):
        raise HTTPException(status_code=400, detail="Each province class needs a different code.")
    if set(h.province_class) != set(PSO_OFFICES):
        raise HTTPException(status_code=400, detail="Choose a class for each of the five provinces.")
    if any(v.strip().upper() not in codes for v in h.province_class.values()):
        raise HTTPException(status_code=400, detail="A province is set to a class that isn't in the list.")
    if set(body.permissions) != set(DEFAULT_RATING_SETTINGS["permissions"]):
        raise HTTPException(status_code=400, detail="The permissions list is incomplete.")
    dates = [hd.date for hd in body.general.holidays]
    if len(dates) != len(set(dates)):
        raise HTTPException(status_code=400, detail="A holiday date is listed twice.")
    est = body.establishment
    if est is not None:
        c = est.crops
        days = [b.max_days for b in c.timeliness.bands]
        if days != sorted(set(days)):
            raise HTTPException(status_code=400, detail="Crops rubric timeliness: list the bands from earliest to latest, each different.")
        names = [n.strip() for n in c.standards]
        if any(not n or len(n) > 200 for n in names):
            raise HTTPException(status_code=400, detail="Each crops rubric standard needs a name of up to 200 characters.")
        if len(c.standard_points) != len(names) + 1 or any(not (0 <= x <= 100) for x in c.standard_points):
            raise HTTPException(status_code=400, detail="Give crops rubric points from 0 to 100 for each number of standards met, from none to all.")
        m = est.multi
        if m is not None:
            days = [b.max_days for b in m.timeliness.bands]
            if days != sorted(set(days)):
                raise HTTPException(status_code=400, detail="LPS:E / LaPAD timeliness: list the bands from earliest to latest, each different.")
            mnames = [n.strip() for n in m.standards]
            if any(not n or len(n) > 200 for n in mnames):
                raise HTTPException(status_code=400, detail="Each LPS:E / LaPAD standard needs a name of up to 200 characters.")
            if len(m.standard_points) != len(mnames) + 1 or any(not (0 <= x <= 100) for x in m.standard_points):
                raise HTTPException(status_code=400, detail="Give LPS:E / LaPAD points from 0 to 100 for each number of standards met, from none to all.")
            for fam, info in EST_MULTI.items():
                sent_codes = [o.code for o in m.outputs.get(fam, [])]
                if sent_codes != [code for code, _ in info["outputs"]]:
                    raise HTTPException(status_code=400, detail=f"{info['name']} outputs: the list is incomplete. Reload the page and try again.")
                if sum(o.weight for o in m.outputs[fam]) <= 0:
                    raise HTTPException(status_code=400, detail=f"{info['name']} outputs: give at least one output a weight.")
    data = json.loads(body.model_dump_json())
    if est is None:
        data["establishment"] = copy.deepcopy(DEFAULT_RATING_SETTINGS["establishment"])
    else:
        data["establishment"]["crops"]["standards"] = [n.strip() for n in est.crops.standards]
        if est.monthly is None:
            data["establishment"]["monthly"] = copy.deepcopy(DEFAULT_RATING_SETTINGS["establishment"]["monthly"])
        elif est.monthly.t_points + est.monthly.qn_points + est.monthly.ql_points <= 0:
            raise HTTPException(status_code=400, detail="MISSI / PPS: give at least one part some points.")
        if est.multi is None:
            data["establishment"]["multi"] = copy.deepcopy(DEFAULT_RATING_SETTINGS["establishment"]["multi"])
        else:
            m = data["establishment"]["multi"]
            m["standards"] = [n.strip() for n in est.multi.standards]
            m["outputs"] = {fam: m["outputs"][fam] for fam in EST_MULTI}
    data["household"]["nr_topics"] = topics
    data["household"]["classes"] = [{**c, "code": c["code"].strip().upper()} for c in data["household"]["classes"]]
    data["household"]["province_class"] = {k: v.strip().upper() for k, v in data["household"]["province_class"].items()}
    data["general"]["holidays"] = sorted(data["general"]["holidays"], key=lambda x: x["date"])
    return data

def _rating_settings(db, year: int) -> dict:
    """The settings for a year: its own if saved, else a copy of the latest earlier
    year's, else the defaults. Returns {settings, saved, locked, locked_at, locked_by_name}."""
    row = db.execute(text("""
        SELECT rs.*, p.name AS locked_by_name FROM rating_settings rs
        LEFT JOIN personnel p ON p.id = rs.locked_by
        WHERE rs.year = :y
    """), {"y": year}).fetchone()
    if row:
        return {
            "settings": _merge_settings(json.loads(row.data)), "saved": True,
            "locked": bool(row.locked), "locked_at": row.locked_at, "locked_by_name": row.locked_by_name,
        }
    earlier = db.execute(
        text("SELECT data FROM rating_settings WHERE year < :y ORDER BY year DESC LIMIT 1"), {"y": year}
    ).fetchone()
    return {
        "settings": _merge_settings(json.loads(earlier.data) if earlier else {}), "saved": False,
        "locked": False, "locked_at": None, "locked_by_name": None,
    }

def _year_locked(db, year) -> bool:
    if year is None:
        return False
    row = db.execute(text("SELECT locked FROM rating_settings WHERE year = :y"), {"y": int(year)}).fetchone()
    return bool(row and row.locked)

def _refuse_if_locked(db, year):
    if _year_locked(db, year):
        raise HTTPException(
            status_code=423,
            detail=f"{year} is locked, so its activities, dates and scores can't change. RSSO or SuperAdmin can unlock it on PAP Monitoring.",
        )

def _pap_year(db, pap_id: str):
    row = db.execute(text("SELECT year FROM paps WHERE id = :id"), {"id": pap_id}).fetchone()
    return row.year if row else None

def _activity_year(db, activity_id: str):
    row = db.execute(text("""
        SELECT p.year FROM pap_monitoring pm JOIN paps p ON p.id = pm.pap_id WHERE pm.id = :id
    """), {"id": activity_id}).fetchone()
    return row.year if row else None

def _may_edit(user, settings: dict, key: str) -> bool:
    """Whether this account may edit an input under the year's permissions grid."""
    if user.portal_role == "SuperAdmin":
        return True
    perm = settings["permissions"].get(key, {})
    if user.portal_role == "RSSO":
        return bool(perm.get("rsso"))
    if user.portal_role == "PSO":
        return bool(perm.get("pso")) or (bool(perm.get("head")) and _is_office_head(user))
    return False

# Field Awards categories. An activity rated for Field Awards belongs to exactly one.
FA_CATEGORIES = ["Household", "Agri", "Establishment", "Censuses", "CBMS"]

FA_OUTPUTS = {"nr": "NR", "narrative report": "NR", "df": "DF", "data files": "DF", "data file": "DF"}
FA_OUTPUT_NAMES = {"NR": "Narrative Report", "DF": "Data Files"}
# Establishment deliverables are tagged with their scoring family (stored in fa_output).
# Multi-output families: a deliverable is one output, tagged "<family>:<output>" (e.g. "LPS:EDRW").
EST_MULTI = {
    "LPS": {"name": "LPS:E", "outputs": [("DF", "Data Files"), ("PSW", "PSW-E"), ("EDRW", "EDRW"),
                                         ("LPF", "Provincial LPFPAS"), ("FMF", "FMF"),
                                         ("NR", "Provincial Narrative Report"), ("AUX", "Summary Report of Auxiliary Info")]},
    "LPD": {"name": "LaPAD", "outputs": [("DF", "Data Files"), ("OT", "Output Tables"), ("EDRW", "EDRW"), ("FMF", "FMF")]},
}
EST_OUTPUTS = {"crops": "CROPS", "crops rubric": "CROPS", "qnr": "QNR", "missi / pps": "QNR", "missi/pps": "QNR",
               "monthly questionnaires": "QNR", "missi / pps questionnaires": "QNR", "monthly questionnaires (missi, pps)": "QNR"}
EST_OUTPUT_NAMES = {"CROPS": "Crops rubric", "QNR": "MISSI / PPS questionnaires"}
for _fam, _info in EST_MULTI.items():
    for _code, _name in _info["outputs"]:
        _tag = f"{_fam}:{_code}"
        EST_OUTPUT_NAMES[_tag] = f"{_info['name']} {_name}"
        for _alias in (_tag, f"{_info['name']} {_name}", f"{_info['name']} {_code}", f"{_info['name']} · {_name}"):
            EST_OUTPUTS[" ".join(_alias.split()).lower()] = _tag

def _est_family(tag) -> Optional[str]:
    """ "crops", "monthly", "LPS" or "LPD" for an Establishment tag; None if untagged or unknown."""
    if tag == "CROPS":
        return "crops"
    if tag == "QNR":
        return "monthly"
    fam = (tag or "").split(":")[0]
    return fam if ":" in (tag or "") and fam in EST_MULTI else None

def _rubric_conf(settings: dict, family: Optional[str]) -> Optional[dict]:
    """The rubric settings a family is scored with (LPS:E and LaPAD share one)."""
    if family == "crops":
        return settings["establishment"]["crops"]
    if family in EST_MULTI:
        return settings["establishment"]["multi"]
    return None

def _clean_est_output(value) -> Optional[str]:
    """ "CROPS" or a multi-output tag ("LPS:EDRW") from its code or name (any case); None if blank."""
    wanted = " ".join((value or "").split()).lower()
    if not wanted:
        return None
    if wanted not in EST_OUTPUTS:
        raise HTTPException(status_code=400, detail=f'Unknown Establishment scoring family "{value}". Use Crops rubric, MISSI / PPS questionnaires, or an LPS:E or LaPAD output (e.g. LPS:EDRW).')
    return EST_OUTPUTS[wanted]
SURVEY_DOMAINS = ["Provincial", "Regional", "National"]

def _clean_fa_output(value) -> Optional[str]:
    """ "NR" / "DF" from NR, DF, Narrative Report or Data Files (any case); None if blank."""
    wanted = " ".join((value or "").split()).lower()
    if not wanted:
        return None
    if wanted not in FA_OUTPUTS:
        raise HTTPException(status_code=400, detail=f'Unknown Field Awards output "{value}". Use Narrative Report or Data Files.')
    return FA_OUTPUTS[wanted]

def _clean_domain(value) -> Optional[str]:
    wanted = (value or "").strip().lower()
    if not wanted:
        return None
    match = next((d for d in SURVEY_DOMAINS if d.lower() == wanted), None)
    if not match:
        raise HTTPException(status_code=400, detail=f'Unknown survey domain "{value}". Use Provincial, Regional or National.')
    return match

def _clean_rating_type(rate_ipcr, rate_field_awards, fa_category, fa_output=None, monitoring_only=False, strict=True):
    """Normalises an activity's rating type. Field Awards needs one known category; a
    Household one may also be tagged as its round's Narrative Report or Data Files (or
    left untagged). Monitoring only means no rating at all. `strict` is kept for callers
    and has no effect now that the tag is optional.
    Returns (ipcr, fa, category, output, monitoring_only)."""
    ipcr = bool(rate_ipcr)
    fa = bool(rate_field_awards)
    if monitoring_only:
        if ipcr or fa:
            raise HTTPException(status_code=400, detail="An activity is either rated or for monitoring only, not both.")
        return False, False, None, None, True
    if not fa:
        return ipcr, False, None, None, False
    wanted = (fa_category or "").strip().lower()
    match = next((c for c in FA_CATEGORIES if c.lower() == wanted), None)
    if not match:
        raise HTTPException(
            status_code=400,
            detail="Choose a Field Awards category: " + ", ".join(FA_CATEGORIES) + ".",
        )
    if match == "Household":
        output = _clean_fa_output(fa_output)
    elif match == "Establishment":
        output = _clean_est_output(fa_output)
    else:
        output = None
    return ipcr, True, match, output, False

PERIOD_ORDER = ["January", "February", "March", "April", "May", "June", "July", "August",
                "September", "October", "November", "December", "Q1", "Q2", "Q3", "Q4", "one-time"]

def _period_of(activity_type, quarter, month) -> str:
    """The period an activity belongs to: its month, its quarter, or "one-time"."""
    if activity_type == "monthly" and month:
        return month
    if activity_type == "quarterly" and quarter:
        return quarter
    return "one-time"

def _check_one_output(db, pap_id: str, period: str, output: Optional[str], exclude_id: Optional[str] = None):
    """A PAP has at most one Narrative Report and one Data Files deliverable per period."""
    if not output:
        return
    multi = _est_family(output) in EST_MULTI
    if output not in FA_OUTPUT_NAMES and not multi:
        return
    rows = db.execute(text("""
        SELECT id, activity_type, quarter, month, output_deliverable FROM pap_monitoring
        WHERE pap_id = :pap_id AND fa_output = :output AND rate_field_awards AND fa_category = :cat
    """), {"pap_id": pap_id, "output": output, "cat": "Establishment" if multi else "Household"}).fetchall()
    for r in rows:
        if r.id != exclude_id and _period_of(r.activity_type, r.quarter, r.month) == period:
            label = "the one-time round" if period == "one-time" else period
            rule = ("Each period has at most one deliverable per output." if multi
                    else "Each period has at most one Narrative Report and one Data Files.")
            name = EST_OUTPUT_NAMES[output] if multi else FA_OUTPUT_NAMES[output]
            raise HTTPException(
                status_code=409,
                detail=f'This PAP already has a {name} for {label}: "{r.output_deliverable}". {rule}',
            )

def _set_round(db, pap_id: str, period: str, weight, domain, user_id=None):
    """Saves a round's weight and survey domain (None clears it)."""
    params = {"pap_id": pap_id, "period": period, "weight": weight, "domain": domain, "by": user_id}
    if db.execute(text("SELECT 1 FROM pap_rounds WHERE pap_id = :pap_id AND period = :period"), params).fetchone():
        db.execute(text("UPDATE pap_rounds SET weight = :weight, domain = :domain, updated_by = :by "
                        "WHERE pap_id = :pap_id AND period = :period"), params)
    else:
        db.execute(text("INSERT INTO pap_rounds (pap_id, period, weight, domain, updated_by) "
                        "VALUES (:pap_id, :period, :weight, :domain, :by)"), params)

def _import_rounds(rows, pap_of):
    """Round weights and domains given on import rows, as {(pap_id, period): (weight, domain)}.
    Rows of the same round must agree. Only Household NR/DF rows may carry them."""
    found = {}
    for row in rows:
        if row.round_weight is None and not (row.survey_domain or "").strip():
            continue
        name = row.output_deliverable
        is_round = (row.rate_field_awards and (row.fa_category or "").strip().lower() == "household"
                    and _clean_fa_output(row.fa_output))
        if not is_round:
            raise HTTPException(status_code=400, detail=f'"{name}": a round weight or survey domain needs a Field Awards Household Narrative Report or Data Files deliverable.')
        key = (pap_of(row), _period_of(row.activity_type, row.quarter, row.month))
        value = (row.round_weight, _clean_domain(row.survey_domain))
        if key in found and found[key] != value:
            raise HTTPException(status_code=400, detail=f'"{name}": its round weight or survey domain differs from the other deliverable of the same period.')
        found[key] = value
    return found

def _check_date_range(start, end, what: str):
    """A start date must not fall after its end date."""
    if start and end and _to_date(start) > _to_date(end):
        raise HTTPException(status_code=400, detail=f"The {what} start date must be on or before its end date.")

def _insert_activity(db, pap_id: str, act, deadline=None, start_date=None) -> str:
    """Adds one activity at the end of a PAP's order and returns its id. `act` is a
    PapActivityTemplate, ActivityCreate or a pap_monitoring row; `deadline` and
    `start_date` override its due end and start dates."""
    ipcr, fa, category, output, monitoring = _clean_rating_type(
        getattr(act, "rate_ipcr", False),
        getattr(act, "rate_field_awards", False),
        getattr(act, "fa_category", None),
        getattr(act, "fa_output", None),
        getattr(act, "monitoring_only", False),
        strict=not hasattr(act, "_mapping"),   # stored rows (copy year) may be untagged
    )
    _check_one_output(db, pap_id, _period_of(act.activity_type, act.quarter, act.month), output)
    end = deadline if deadline is not None else act.deadline
    start = start_date if start_date is not None else getattr(act, "start_date", None)
    if not start:
        raise HTTPException(
            status_code=400,
            detail=f'"{act.output_deliverable}" has no start date. Use the end date if they are the same day.',
        )
    _check_date_range(start, end, "due")
    next_order = db.execute(
        text("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM pap_monitoring WHERE pap_id = :pap_id"),
        {"pap_id": pap_id},
    ).scalar()
    act_id = str(uuid.uuid4())
    db.execute(text("""
        INSERT INTO pap_monitoring
        (id, pap_id, activity_type, quarter, month, output_deliverable, start_date, deadline, response_rate_fillable,
         rate_ipcr, rate_field_awards, fa_category, fa_output, monitoring_only, sort_order)
        VALUES (:id, :pap_id, :activity_type, :quarter, :month, :output_deliverable, :start_date, :deadline, :rfill,
                :ipcr, :fa, :category, :output, :monitoring, :sort_order)
    """), {
        "id": act_id, "pap_id": pap_id,
        "activity_type": act.activity_type, "quarter": act.quarter, "month": act.month,
        "output_deliverable": act.output_deliverable,
        "start_date": start, "deadline": end,
        "rfill": act.response_rate_fillable,
        "ipcr": ipcr, "fa": fa, "category": category, "output": output, "monitoring": monitoring,
        "sort_order": next_order,
    })
    return act_id

PAP_SERVICES = [
    "NATIONAL CENSUSES SERVICE",
    "MACROECONOMIC ACCOUNTS SERVICE",
    "COMMUNITY BASED STATISTICS SERVICE",
    "SOCIAL SECTOR STATISTICS SERVICE",
    "ECONOMIC SECTOR STATISTICS SERVICE",
]

def _clean_service(value: Optional[str]) -> Optional[str]:
    """Empty means 'not set'. Anything else must be one of PAP_SERVICES."""
    if value is None or not value.strip():
        return None
    value = " ".join(value.split()).upper()
    if value not in PAP_SERVICES:
        raise HTTPException(status_code=400, detail=f"Unknown service: {value}")
    return value

def _manila_today() -> date:
    return datetime.now(timezone(timedelta(hours=8))).date()

def _clean_year(value: Optional[int]) -> int:
    if value is None:
        return _manila_today().year
    if not 2000 <= int(value) <= 2100:
        raise HTTPException(status_code=400, detail="Year must be between 2000 and 2100.")
    return int(value)

def _pap_years(db: Session) -> dict:
    """Years that have PAPs, the current year, and the year pages should open on:
    the current year if it has PAPs, otherwise the latest year that does."""
    current = _manila_today().year
    years = sorted(
        {int(r[0]) for r in db.execute(text("SELECT DISTINCT year FROM paps WHERE year IS NOT NULL")).fetchall()},
        reverse=True,
    )
    if current in years or not years:
        default = current
    else:
        earlier = [y for y in years if y < current]
        default = earlier[0] if earlier else years[-1]
    return {"years": years, "current_year": current, "default_year": default}

class PapCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    service: Optional[str] = None
    year: Optional[int] = None
    offices: Optional[List[str]] = Field(default=None, max_length=10)   # provinces/domains covered
    outputs: List[PapActivityTemplate] = Field(default=[], max_length=500)

class PapUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    service: Optional[str] = None
    year: Optional[int] = None
    offices: Optional[List[str]] = Field(default=None, max_length=10)   # provinces/domains covered

class PapCopyYear(BaseModel):
    from_year: int
    to_year: int
    # Copy only these PAPs (all from from_year). Leave out to copy every PAP of the year.
    pap_ids: Optional[List[str]] = Field(default=None, max_length=1000)

class ActivityBulkCreate(BaseModel):
    pap_id: str = Field(max_length=36)
    activities: List[PapActivityTemplate] = Field(max_length=500)

# ─────────────────────────────────────────────
# Auth Endpoints
# ─────────────────────────────────────────────
def _session_response(db: Session, row, email: str, extra: Optional[dict] = None) -> dict:
    if MAINTENANCE_MODE and row.portal_role != "SuperAdmin":
        raise HTTPException(status_code=503, detail="The portal is down for maintenance. Please try again later.")
    return {"access_token": create_token(email), "token_type": "bearer", "user": public_person(row), **(extra or {})}

@app.post("/api/auth/login")
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    """Email and password sign-in. Returns a JWT."""
    key = _login_key(body.email)
    _check_login_allowed(db, key, request)
    row = db.execute(text("SELECT * FROM personnel WHERE email = :email"), {"email": body.email}).fetchone()
    stored = row.password_hash if row and row.password_hash else _DUMMY_HASH
    if not check_password(body.password, stored) or not row or not row.password_hash:
        audit(db, "login.failed", target=key, request=request, actor_email=key,
              detail=None if row else "unknown email")
        # Same message whether the email exists or not.
        raise HTTPException(status_code=401, detail="Invalid email or password. Staff without a portal password sign in with Google.")
    if not _account_active(row):
        audit(db, "login.denied", target=key, request=request, actor_email=key,
              detail=f"account {row.account_status or 'not provisioned'}")
        raise HTTPException(status_code=403, detail=ACCOUNT_INACTIVE_MESSAGE)
    result = _session_response(db, row, row.email, {
        # Asks the website to send the user to the change-password page.
        "password_change_required": password_problem(body.password, row.email) is not None,
    })
    audit(db, "login.success", actor=row, request=request, detail="password")
    return result

@app.post("/api/auth/google")
def google_login(body: GoogleLoginRequest, request: Request, db: Session = Depends(get_db)):
    """Google sign-in. Only for emails that are in the personnel directory."""
    import urllib.request
    import json

    if not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google Sign-In is not configured on the server.")
    try:
        # Google's tokeninfo endpoint checks the signature and expiry.
        google_url = f"https://oauth2.googleapis.com/tokeninfo?id_token={quote(body.id_token, safe='')}"
        req = urllib.request.Request(google_url, headers={"User-Agent": "SOCD-Portal"})
        with urllib.request.urlopen(req, timeout=10) as response:
            token_data = json.loads(response.read().decode())
    except Exception as e:
        print(f"Google token check failed: {e!r}", flush=True)
        raise HTTPException(status_code=401, detail="Google sign-in failed. Please try again.")

    if token_data.get("aud") != GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=401, detail="Google token was not issued for this portal.")
    if token_data.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(status_code=401, detail="Google token has an invalid issuer.")
    email = token_data.get("email")
    email_verified = token_data.get("email_verified")
    if not email or (email_verified is not True and str(email_verified).lower() != "true"):
        raise HTTPException(status_code=400, detail="Google account email is unverified or invalid.")

    row = db.execute(text("SELECT * FROM personnel WHERE email = :email"), {"email": email}).fetchone()
    if not row:
        audit(db, "login.denied", target=email, request=request, actor_email=email, detail="Google account not in the directory")
        raise HTTPException(
            status_code=403,
            detail="This Google account is not in the personnel directory. Ask a SuperAdmin to add your email.",
        )

    if not _account_active(row):
        audit(db, "login.denied", target=email, request=request, actor_email=email,
              detail=f"Google; account {row.account_status or 'not provisioned'}")
        raise HTTPException(status_code=403, detail=ACCOUNT_INACTIVE_MESSAGE)

    picture = token_data.get("picture")
    if picture and not row.photo_url and str(picture).startswith("https://"):
        db.execute(text("UPDATE personnel SET photo_url = :photo WHERE id = :id"), {"photo": picture, "id": row.id})
        db.commit()
        row = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": row.id}).fetchone()

    result = _session_response(db, row, row.email)
    audit(db, "login.success", actor=row, request=request, detail="google")
    return result

@app.post("/api/auth/logout")
def logout_endpoint(request: Request, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Ends this session for good: the token is refused from now on, even if it was copied."""
    if not authorization or not authorization.startswith("Bearer "):
        return {"success": True}
    try:
        claims = decode_claims(authorization.split(" ", 1)[1])
    except HTTPException:
        return {"success": True}
    if claims.get("jti"):
        db.execute(text("INSERT IGNORE INTO revoked_tokens (jti, expires_at) VALUES (:jti, :exp)"), {
            "jti": claims["jti"], "exp": datetime.utcfromtimestamp(int(claims["exp"])),
        })
        db.commit()
    audit(db, "logout", request=request, actor_email=claims.get("sub"))
    return {"success": True}

def _end_other_sessions(db: Session, staff_id: str) -> None:
    """Every token issued before now stops working for this person."""
    db.execute(text("UPDATE personnel SET sessions_valid_after = :t WHERE id = :id"),
               {"t": datetime.utcnow().replace(microsecond=0), "id": staff_id})

@app.post("/api/auth/change-password")
def change_password(body: ChangePasswordRequest, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    """The signed-in person changes their own password. Other sessions are signed out.
    Accounts without a password (Google sign-in) can't add one here: otherwise a stolen
    session could be turned into a permanent password. A SuperAdmin or RSSO sets it instead."""
    if not user.password_hash:
        raise HTTPException(status_code=400, detail="This account signs in with Google. Ask a SuperAdmin to set a password if you need one.")
    if not check_password(body.current_password, user.password_hash):
        audit(db, "password.change_failed", actor=user, request=request, detail="wrong current password")
        raise HTTPException(status_code=400, detail="Your current password is not correct.")
    problem = password_problem(body.new_password, user.email)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    if body.new_password == body.current_password:
        raise HTTPException(status_code=400, detail="Choose a password different from your current one.")
    db.execute(text("UPDATE personnel SET password_hash = :h WHERE id = :id"),
               {"h": hash_password(body.new_password), "id": user.id})
    _end_other_sessions(db, user.id)
    db.commit()
    audit(db, "password.changed", actor=user, target=user.email, request=request)
    # A fresh token, so this browser stays signed in.
    return {"success": True, "access_token": create_token(user.email)}

@app.post("/api/auth/set-password")
def set_password(body: SetPasswordRequest, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """SuperAdmin or RSSO sets a staff member's password. Only a SuperAdmin can do it for a SuperAdmin."""
    target = db.execute(text("SELECT * FROM personnel WHERE email = :email"), {"email": body.email}).fetchone()
    if not target:
        raise HTTPException(status_code=404, detail="Personnel not found")
    _guard_account_change(db, user, target, new_role=target.portal_role)
    if getattr(target, "account_status", "active") is None:
        raise HTTPException(status_code=400, detail="This person has no portal account yet. Provision one in User Accounts first.")
    problem = password_problem(body.password, target.email)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    db.execute(text("UPDATE personnel SET password_hash = :h WHERE id = :id"),
               {"h": hash_password(body.password), "id": target.id})
    _end_other_sessions(db, target.id)
    db.commit()
    audit(db, "password.set", actor=user, target=target.email, request=request)
    return {"success": True, "message": f"Password set for {target.email}"}

# ─────────────────────────────────────────────
# Activity log and backup (SuperAdmin only)
# ─────────────────────────────────────────────
@app.get("/api/audit-log")
def get_audit_log(
    limit: int = 200,
    action: Optional[str] = None,
    user=Depends(verify_true_superadmin),
    db: Session = Depends(get_db),
):
    """The latest events, newest first. `action` filters by prefix, e.g. "login"."""
    limit = max(1, min(int(limit), 1000))
    query = "SELECT id, at, actor_email, action, target, ip, detail FROM audit_log"
    params: dict = {"limit": limit}
    if action:
        query += " WHERE action LIKE :action"
        params["action"] = action.replace("%", "").replace("_", "\\_")[:64] + "%"
    query += " ORDER BY at DESC, id DESC LIMIT :limit"
    rows = db.execute(text(query), params).fetchall()
    since = datetime.utcnow() - timedelta(hours=24)
    failed_24h = db.execute(text(
        "SELECT COUNT(*) FROM audit_log WHERE action IN ('login.failed', 'login.blocked', 'login.denied') AND at >= :since"
    ), {"since": since}).scalar()
    return {"events": [dict(r._mapping) for r in rows], "failed_sign_ins_24h": failed_24h}

BACKUP_TABLES = [
    "personnel", "paps", "pap_monitoring", "pap_submissions", "pap_focal_persons",
    "leave_requests", "links", "announcements", "trainings", "training_attendees",
]

@app.get("/api/admin/backup")
def download_backup(request: Request, user=Depends(verify_true_superadmin), db: Session = Depends(get_db)):
    """Every table as JSON, for an off-site copy. Password hashes are left out."""
    from fastapi.encoders import jsonable_encoder
    data = {}
    for table in BACKUP_TABLES:
        rows = db.execute(text(f"SELECT * FROM {table}")).fetchall()
        data[table] = [
            {k: v for k, v in dict(r._mapping).items() if k != "password_hash"}
            for r in rows
        ]
    audit(db, "backup.downloaded", actor=user, request=request,
          detail=", ".join(f"{t}: {len(v)}" for t, v in data.items()))
    return JSONResponse(
        content=jsonable_encoder({"created_at": datetime.utcnow().isoformat() + "Z", "tables": data}),
        headers={"Content-Disposition": f'attachment; filename="socd-portal-backup-{_manila_today()}.json"'},
    )

# ─────────────────────────────────────────────
# Me Endpoint
# ─────────────────────────────────────────────
@app.get("/api/me")
def get_me(user=Depends(verify_session), db: Session = Depends(get_db)):
    """Return the current authenticated user's personnel record."""
    me = public_person(user)
    me["has_password"] = bool(user.password_hash)
    me["is_office_head"] = _is_office_head(user)
    me.pop("sessions_valid_after", None)
    me["status"] = effective_status(me.get("status"), statuses_from_leaves(db, _manila_today()).get(me["id"]))
    return me

# ─────────────────────────────────────────────
# Personnel Endpoints
# ─────────────────────────────────────────────
@app.get("/api/personnel")
def get_personnel(user=Depends(verify_session), db: Session = Depends(get_db)):
    """
    Return the personnel directory for the whole region, for every signed-in role.
    Only SuperAdmin and RSSO can change it (see the endpoints below).
    """
    rows = db.execute(
        text("SELECT * FROM personnel ORDER BY unit, name")
    ).fetchall()
    on_leave = statuses_from_leaves(db, _manila_today())
    people = []
    for r in rows:
        person = public_person(r)
        person["status"] = effective_status(person.get("status"), on_leave.get(person["id"]))
        people.append(person)
    return people

@app.post("/api/personnel")
def add_personnel(staff: PersonnelBase, request: Request, user=Depends(verify_staff_manager), db: Session = Depends(get_db)):
    """Adds a personnel record. It gets no portal account: a SuperAdmin or RSSO provisions
    one in User Accounts. (Imports use this too, so importing never creates accounts.)"""
    _guard_head_staff_change(user, staff.office)
    _check_office(staff.office)
    new_id = str(uuid.uuid4())
    try:
        db.execute(text("""
            INSERT INTO personnel (id, name, email, role, unit, office, local_ext, portal_role, status,
                                   account_status, personnel_status)
            VALUES (:id, :name, :email, :role, :unit, :office, :local_ext, NULL, 'in-office', NULL, 'active')
        """), {
            "id": new_id, "name": staff.name, "email": staff.email,
            "role": staff.role, "unit": staff.office, "office": staff.office,
            "local_ext": staff.local_ext,
        })
        db.commit()
        row = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": new_id}).fetchone()
        audit(db, "personnel.added", actor=user, target=staff.email, request=request, detail=f"office: {staff.office}")
        return {"success": True, "data": public_person(row)}
    except Exception as e:
        db.rollback()
        if "Duplicate entry" in str(e) or "1062" in str(e):
            raise HTTPException(status_code=400, detail="A staff member with this email already exists.")
        raise server_error("Error creating staff", e)

@app.put("/api/personnel/{id}")
def update_personnel(id: str, staff: PersonnelBase, request: Request, user=Depends(verify_staff_manager), db: Session = Depends(get_db)):
    """Edits a personnel record (name, email, position, office, contact). The portal role
    is changed in User Accounts. The email is also the sign-in identity, so a SuperAdmin
    record can only be edited by a SuperAdmin, and a new email ends the person's sessions."""
    current = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": id}).fetchone()
    if not current:
        raise HTTPException(status_code=404, detail="Personnel record not found")
    _guard_head_staff_change(user, staff.office, current)
    _guard_account_change(db, user, current, new_role=current.portal_role)
    _check_office(staff.office)
    if current.account_status and current.portal_role and not _office_fits_role(current.portal_role, staff.office):
        raise HTTPException(status_code=400, detail=(
            f"{current.name} has a {current.portal_role} account, which can't be assigned to {staff.office}. "
            "Change the account's role and office together in User Accounts."))
    try:
        db.execute(text("""
            UPDATE personnel
            SET name=:name, email=:email, role=:role,
                unit=:unit, office=:office, local_ext=:local_ext
            WHERE id=:id
        """), {
            "name": staff.name, "email": staff.email, "role": staff.role,
            "unit": staff.office, "office": staff.office,
            "local_ext": staff.local_ext, "id": id,
        })
        if (current.email or "").lower() != staff.email.lower():
            _end_other_sessions(db, id)
        db.commit()
        row = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": id}).fetchone()
        changes = [f"{k}: {getattr(current, k)} → {v}" for k, v in
                   (("email", staff.email), ("office", staff.office), ("role", staff.role))
                   if (getattr(current, k) or None) != (v or None)]
        audit(db, "personnel.updated", actor=user, target=current.email, request=request, detail="; ".join(changes) or None)
        return {"success": True, "data": public_person(row)}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        if "Duplicate entry" in str(e) or "1062" in str(e):
            raise HTTPException(status_code=400, detail="A staff member with this email already exists.")
        raise server_error("Error updating staff", e)

@app.patch("/api/personnel/{id}/status")
def update_status(id: str, body: StatusUpdate, request: Request, user=Depends(verify_staff_manager), db: Session = Depends(get_db)):
    if body.status not in ["in-office", "wfh", "on-leave", "fieldwork"]:
        raise HTTPException(status_code=400, detail="Invalid status value")
    if user.portal_role == "PSO":
        target = db.execute(text("SELECT office, portal_role FROM personnel WHERE id = :id"), {"id": id}).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Personnel record not found")
        _guard_head_staff_change(user, target.office, target)
    try:
        result = db.execute(
            text("UPDATE personnel SET status=:status WHERE id=:id"),
            {"status": body.status, "id": id}
        )
        db.commit()
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Personnel record not found")
        row = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": id}).fetchone()
        audit(db, "personnel.status", actor=user, target=id, request=request)
        return {"success": True, "data": public_person(row)}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error updating status", e)

class PersonnelStatusUpdate(BaseModel):
    personnel_status: str = Field(max_length=16)

@app.patch("/api/personnel/{id}/personnel-status")
def update_personnel_status(id: str, body: PersonnelStatusUpdate, request: Request,
                            user=Depends(verify_staff_manager), db: Session = Depends(get_db)):
    """Marks a person inactive (they left the organization) or active again.
    Inactive also deactivates their portal account and ends their sessions; their record,
    PAP assignments, submissions and ratings stay. Making them active again doesn't
    reactivate the account: that is done in User Accounts."""
    if body.personnel_status not in PERSONNEL_STATUSES:
        raise HTTPException(status_code=400, detail="Personnel status must be active or inactive.")
    current = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": id}).fetchone()
    if not current:
        raise HTTPException(status_code=404, detail="Personnel record not found")
    _guard_head_staff_change(user, current.office, current)
    _guard_account_change(db, user, current, new_role=current.portal_role)
    if current.id == user.id and body.personnel_status == "inactive":
        raise HTTPException(status_code=400, detail="You can't mark yourself inactive.")
    if body.personnel_status == "inactive":
        _guard_last_superadmin(db, current)
        db.execute(text("""UPDATE personnel SET personnel_status = 'inactive',
                           account_status = CASE WHEN account_status IS NULL THEN NULL ELSE 'deactivated' END
                           WHERE id = :id"""), {"id": id})
        _end_other_sessions(db, id)
    else:
        db.execute(text("UPDATE personnel SET personnel_status = 'active' WHERE id = :id"), {"id": id})
    db.commit()
    audit(db, f"personnel.{body.personnel_status}", actor=user, target=current.email, request=request,
          detail="account deactivated" if body.personnel_status == "inactive" and current.account_status == "active" else None)
    return {"success": True}

@app.delete("/api/personnel/{id}")
def delete_personnel(id: str, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Deletes a record entered by mistake. Someone with PAP focal-person history can't be
    deleted (it would erase their name from those PAPs in every year): mark them inactive."""
    current = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": id}).fetchone()
    if not current:
        raise HTTPException(status_code=404, detail="Personnel record not found")
    if current.id == user.id:
        raise HTTPException(status_code=400, detail="You can't delete your own account.")
    _guard_account_change(db, user, current, new_role=None)
    history = db.execute(text(
        "SELECT COUNT(*) FROM pap_focal_persons WHERE focal_id = :id OR alternate_id = :id"), {"id": id}).scalar()
    if history:
        raise HTTPException(status_code=400, detail=(
            f"{current.name} is focal person or alternate on {history} PAP assignment(s). Deleting would erase "
            "that history, so mark them inactive instead (this also deactivates their account)."))
    try:
        db.execute(text("DELETE FROM personnel WHERE id=:id"), {"id": id})
        db.commit()
        audit(db, "personnel.deleted", actor=user, target=current.email, request=request, detail=current.name)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error deleting staff", e)

# ─────────────────────────────────────────────
# User Accounts (SuperAdmin and RSSO)
# A portal account is the account part of a personnel record: portal_role, account_status,
# password_hash. Provisioning never creates a second record. Only a SuperAdmin can give
# the SuperAdmin role or change a SuperAdmin account (_guard_account_change).
# ─────────────────────────────────────────────
ACCOUNT_STATUSES = ("active", "deactivated")
PERSONNEL_STATUSES = ("active", "inactive")
# Offices each role can be assigned to. RSSO staff work in the regional office (its
# divisions, or "RSSO" itself); PSO staff in a province. SuperAdmin can be anywhere.
def _role_offices(role: str) -> tuple:
    """(Defined as a function: the office lists are declared further down this file.)"""
    return {
        "RSSO": RSSO_STAFF_OFFICES,
        "PSO": tuple(PSO_OFFICES),
        "SuperAdmin": RSSO_STAFF_OFFICES + tuple(PSO_OFFICES),
    }.get(role, ())

def _check_office(office: str) -> None:
    if office not in _role_offices("SuperAdmin"):
        raise HTTPException(status_code=400, detail=f"Unknown office: {office}")

def _office_fits_role(role: str, office: Optional[str]) -> bool:
    return office in _role_offices(role)

def _check_role_office(role: Optional[str], office: Optional[str]) -> None:
    if role not in PORTAL_ROLES:
        raise HTTPException(status_code=400, detail="Choose a system role: SuperAdmin, RSSO or PSO.")
    if not _office_fits_role(role, office):
        allowed = "a province" if role == "PSO" else "the regional office (ORD, CRASD, SOCD or RSSO)"
        raise HTTPException(status_code=400, detail=f"A {role} account must be assigned to {allowed}, not {office}.")

def _guard_last_superadmin(db: Session, target) -> None:
    """The last active SuperAdmin account can't be deactivated or lose its role."""
    if target.portal_role != "SuperAdmin" or target.account_status != "active":
        return
    others = db.execute(text("""SELECT COUNT(*) FROM personnel WHERE portal_role = 'SuperAdmin'
                                AND account_status = 'active' AND id <> :id"""), {"id": target.id}).scalar()
    if not others:
        raise HTTPException(status_code=400, detail="This is the last active SuperAdmin account.")

def verify_account_provisioner(user=Depends(verify_session)):
    """SuperAdmin, RSSO, or the head of a PSO office (who provisions PSO accounts for
    their own office's staff only; see _guard_head_provision)."""
    if user.portal_role in ("SuperAdmin", "RSSO") or _is_office_head(user):
        return user
    raise HTTPException(status_code=403, detail="Only RSSO, SuperAdmin or the head of an office can provision accounts.")

def _guard_head_provision(user, target, role: str, office: str) -> None:
    """A head of office provisions only PSO accounts, for their own office's staff."""
    if user.portal_role in ("SuperAdmin", "RSSO"):
        return
    if target.office != user.office:
        raise HTTPException(status_code=403, detail="Heads of office can only provision accounts for their own office's staff.")
    if role != "PSO" or office != user.office:
        raise HTTPException(status_code=403, detail=f"Heads of office can only provision PSO accounts in {user.office}.")

def _account_target(db: Session, person_id: str):
    row = db.execute(text("SELECT * FROM personnel WHERE id = :id"), {"id": person_id}).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Personnel record not found.")
    return row

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

@app.get("/api/accounts")
def list_accounts(user=Depends(verify_account_provisioner), db: Session = Depends(get_db)):
    """Personnel records with their account details (never the password hash), and totals.
    SuperAdmin and RSSO see everyone; a head of office sees their own office's staff."""
    scoped = user.portal_role not in ("SuperAdmin", "RSSO")
    rows = db.execute(text(f"""
        SELECT id, name, email, role, office, portal_role, account_status, personnel_status,
               password_hash IS NOT NULL AS has_password, account_created_at, created_at
        FROM personnel {"WHERE office = :office" if scoped else ""} ORDER BY name
    """), {"office": user.office} if scoped else {}).fetchall()
    people = []
    for r in rows:
        d = dict(r._mapping)
        d["has_password"] = bool(d["has_password"])
        d["is_office_head"] = _is_office_head(r)
        people.append(d)
    return {
        "summary": {
            "accounts": sum(1 for p in people if p["account_status"]),
            "active": sum(1 for p in people if p["account_status"] == "active"),
            "deactivated": sum(1 for p in people if p["account_status"] == "deactivated"),
            "not_provisioned": sum(1 for p in people if not p["account_status"] and p["personnel_status"] == "active"),
        },
        "people": people,
    }

class ProvisionRequest(BaseModel):
    portal_role: str = Field(max_length=16)
    office: str = Field(max_length=100)
    auth: str = Field(max_length=16)        # "google" | "password"
    password: Optional[str] = Field(default=None, max_length=PASSWORD_MAX_LENGTH)
    account_status: str = Field(default="active", max_length=16)

@app.post("/api/accounts/{person_id}/provision")
def provision_account(person_id: str, body: ProvisionRequest, request: Request,
                      user=Depends(verify_account_provisioner), db: Session = Depends(get_db)):
    """Gives an existing personnel record a portal account. The account uses the record's
    own email, so Google sign-in matches it; a password is optional."""
    target = _account_target(db, person_id)
    _guard_head_provision(user, target, body.portal_role, body.office)
    if target.account_status:
        raise HTTPException(status_code=409, detail=f"{target.name} already has a portal account.")
    if target.personnel_status != "active":
        raise HTTPException(status_code=400, detail=f"{target.name} is marked inactive. Mark them active in the Personnel Directory first.")
    if not EMAIL_PATTERN.match(target.email or ""):
        raise HTTPException(status_code=400, detail="The personnel record's email isn't valid. Correct it in the Personnel Directory first.")
    _guard_account_change(db, user, target, new_role=body.portal_role)
    _check_role_office(body.portal_role, body.office)
    if body.account_status not in ACCOUNT_STATUSES:
        raise HTTPException(status_code=400, detail="Account status must be active or deactivated.")
    if body.auth not in ("google", "password"):
        raise HTTPException(status_code=400, detail="Choose Google sign-in or a password.")
    password_hash = None
    if body.auth == "password":
        problem = password_problem(body.password or "", target.email)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        password_hash = hash_password(body.password)
    result = db.execute(text("""
        UPDATE personnel SET portal_role = :role, office = :office, unit = :office,
               account_status = :status, account_created_at = :now,
               password_hash = COALESCE(:hash, password_hash)
        WHERE id = :id AND account_status IS NULL
    """), {"role": body.portal_role, "office": body.office, "status": body.account_status,
           "now": datetime.utcnow().replace(microsecond=0), "hash": password_hash, "id": target.id})
    if result.rowcount != 1:   # someone provisioned it a moment ago
        db.rollback()
        raise HTTPException(status_code=409, detail=f"{target.name} already has a portal account.")
    _end_other_sessions(db, target.id)
    db.commit()
    audit(db, "account.provisioned", actor=user, target=target.email, request=request,
          detail=f"role: {body.portal_role}; office: {body.office}; sign-in: {body.auth}; status: {body.account_status}")
    return {"success": True}

class AccountUpdate(BaseModel):
    portal_role: str = Field(max_length=16)
    office: str = Field(max_length=100)

@app.patch("/api/accounts/{person_id}")
def update_account(person_id: str, body: AccountUpdate, request: Request,
                   user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Changes an account's system role and office together, so they always fit.
    A role change ends the person's sessions; an office change applies on their next request."""
    target = _account_target(db, person_id)
    if not target.account_status:
        raise HTTPException(status_code=400, detail=f"{target.name} has no portal account yet.")
    _guard_account_change(db, user, target, new_role=body.portal_role)
    _check_role_office(body.portal_role, body.office)
    if target.id == user.id and body.portal_role != target.portal_role:
        raise HTTPException(status_code=400, detail="You can't change your own role.")
    if target.portal_role == "SuperAdmin" and body.portal_role != "SuperAdmin":
        _guard_last_superadmin(db, target)
    db.execute(text("UPDATE personnel SET portal_role = :role, office = :office, unit = :office WHERE id = :id"),
               {"role": body.portal_role, "office": body.office, "id": target.id})
    if body.portal_role != target.portal_role:
        _end_other_sessions(db, target.id)
    db.commit()
    if body.portal_role != target.portal_role:
        audit(db, "account.role_changed", actor=user, target=target.email, request=request,
              detail=f"{target.portal_role or 'none'} → {body.portal_role}")
    if body.office != target.office:
        audit(db, "account.office_changed", actor=user, target=target.email, request=request,
              detail=f"{target.office} → {body.office}")
    return {"success": True}

def _set_account_status(db: Session, user, person_id: str, status: str, request: Request) -> dict:
    target = _account_target(db, person_id)
    if not target.account_status:
        raise HTTPException(status_code=400, detail=f"{target.name} has no portal account yet.")
    _guard_account_change(db, user, target, new_role=target.portal_role)
    if status == "deactivated":
        if target.id == user.id:
            raise HTTPException(status_code=400, detail="You can't deactivate your own account.")
        _guard_last_superadmin(db, target)
    elif target.personnel_status != "active":
        raise HTTPException(status_code=400, detail=f"{target.name} is marked inactive. Mark them active in the Personnel Directory first.")
    db.execute(text("UPDATE personnel SET account_status = :s WHERE id = :id"), {"s": status, "id": target.id})
    if status == "deactivated":
        _end_other_sessions(db, target.id)
    db.commit()
    audit(db, "account.deactivated" if status == "deactivated" else "account.activated",
          actor=user, target=target.email, request=request)
    return {"success": True}

@app.post("/api/accounts/{person_id}/deactivate")
def deactivate_account(person_id: str, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Stops the account from signing in and ends its sessions. The personnel record and
    everything linked to it stay."""
    return _set_account_status(db, user, person_id, "deactivated", request)

@app.post("/api/accounts/{person_id}/activate")
def activate_account(person_id: str, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    return _set_account_status(db, user, person_id, "active", request)

@app.delete("/api/accounts/{person_id}/password")
def remove_password(person_id: str, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Removes the portal password: the account then signs in with Google only."""
    target = _account_target(db, person_id)
    _guard_account_change(db, user, target, new_role=target.portal_role)
    if not target.password_hash:
        return {"success": True}
    db.execute(text("UPDATE personnel SET password_hash = NULL WHERE id = :id"), {"id": target.id})
    _end_other_sessions(db, target.id)
    db.commit()
    audit(db, "password.removed", actor=user, target=target.email, request=request)
    return {"success": True}

# ─────────────────────────────────────────────
# PAP Endpoints
# ─────────────────────────────────────────────
@app.get("/api/paps")
def get_paps(year: Optional[int] = None, user=Depends(verify_session), db: Session = Depends(get_db)):
    if year is not None:
        rows = db.execute(text("SELECT * FROM paps WHERE year = :year ORDER BY name"), {"year": year}).fetchall()
    else:
        rows = db.execute(text("SELECT * FROM paps ORDER BY name")).fetchall()
    return [dict(r._mapping) for r in rows]

@app.get("/api/pap-years")
def get_pap_years(user=Depends(verify_session), db: Session = Depends(get_db)):
    return _pap_years(db)

# Declared before /api/paps/{pap_id} so "overview" isn't read as a PAP id.
@app.get("/api/paps/overview")
def get_paps_overview(
    year: Optional[int] = None,
    with_activities: bool = False,
    user=Depends(verify_session),
    db: Session = Depends(get_db),
):
    """
    Everything a year page needs in one request: the year info (years with PAPs,
    current and default year), the chosen year (or the default one), and that
    year's PAPs, optionally each with its activities.
    """
    info = _pap_years(db)
    chosen = year or info["default_year"]
    paps = [dict(r._mapping) for r in db.execute(
        text("SELECT * FROM paps WHERE year = :year ORDER BY name"), {"year": chosen}
    ).fetchall()]
    if with_activities:
        acts = db.execute(text("""
            SELECT pm.*, p.name AS pap_name
            FROM pap_monitoring pm
            JOIN paps p ON p.id = pm.pap_id
            WHERE p.year = :year
            ORDER BY pm.sort_order, pm.deadline
        """), {"year": chosen}).fetchall()
        by_pap = {}
        for a in acts:
            by_pap.setdefault(a.pap_id, []).append(dict(a._mapping))
        for pap in paps:
            pap["activities"] = by_pap.get(pap["id"], [])
    return {**info, "year": chosen, "paps": paps}

@app.get("/api/paps/{pap_id}")
def get_pap(pap_id: str, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Return a single PAP by ID."""
    row = db.execute(text("SELECT * FROM paps WHERE id = :id"), {"id": pap_id}).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="PAP not found")
    return dict(row._mapping)

@app.post("/api/paps")
def create_pap(body: PapCreate, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can create PAPs.")
    service = _clean_service(body.service)
    year = _clean_year(body.year)
    _refuse_if_locked(db, year)
    offices = _clean_coverage(body.offices) if body.offices is not None else None
    pap_id = str(uuid.uuid4())
    try:
        db.execute(text("INSERT INTO paps (id, name, service, year, offices) VALUES (:id, :name, :service, :year, :offices)"),
                   {"id": pap_id, "name": body.name, "service": service, "year": year, "offices": offices})
        rounds = _import_rounds(body.outputs, lambda _row: pap_id)
        for out in body.outputs:
            _insert_activity(db, pap_id, out)
        for (rp, period), (weight, domain) in rounds.items():
            _set_round(db, rp, period, weight, domain, user.id)
        db.commit()
        pap_row = db.execute(text("SELECT * FROM paps WHERE id = :id"), {"id": pap_id}).fetchone()
        audit(db, "pap.created", actor=user, target=body.name, request=request)
        return {"success": True, "data": dict(pap_row._mapping)}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error creating PAP", e)

@app.put("/api/paps/{id}")
def update_pap(id: str, body: PapUpdate, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can edit PAPs.")
    _refuse_if_locked(db, _pap_year(db, id))
    # Only change the service when the request includes it, so a rename alone keeps it.
    fields_set = getattr(body, "model_fields_set", None) or getattr(body, "__fields_set__", set())
    try:
        updates = {"name": body.name}
        if "service" in fields_set:
            updates["service"] = _clean_service(body.service)
        if "year" in fields_set and body.year is not None:
            updates["year"] = _clean_year(body.year)
        if "offices" in fields_set and body.offices is not None:
            updates["offices"] = _clean_coverage(body.offices)
            old = db.execute(text("SELECT offices FROM paps WHERE id = :id"), {"id": id}).fetchone()
            if old is not None:
                _log_changes(db, user, id, None, [("coverage", _coverage_text(old.offices), _coverage_text(updates["offices"]))],
                             subject="PAP")
        set_clause = ", ".join(f"{k} = :{k}" for k in updates)
        result = db.execute(text(f"UPDATE paps SET {set_clause} WHERE id = :id"), {**updates, "id": id})
        db.commit()
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="PAP not found")
        row = db.execute(text("SELECT * FROM paps WHERE id = :id"), {"id": id}).fetchone()
        audit(db, "pap.updated", actor=user, target=id, request=request)
        return {"success": True, "data": dict(row._mapping)}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error updating PAP", e)

@app.delete("/api/paps/{id}")
def delete_pap(id: str, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can delete PAPs.")
    _refuse_if_locked(db, _pap_year(db, id))
    try:
        # pap_monitoring rows cascade-delete via FK
        db.execute(text("DELETE FROM pap_monitoring WHERE pap_id = :id"), {"id": id})
        db.execute(text("DELETE FROM pap_focal_persons WHERE pap_id = :id"), {"id": id})
        db.execute(text("DELETE FROM pap_rounds WHERE pap_id = :id"), {"id": id})
        db.execute(text("DELETE FROM pap_workload WHERE pap_id = :id"), {"id": id})
        db.execute(text("DELETE FROM paps WHERE id = :id"), {"id": id})
        db.commit()
        audit(db, "pap.deleted", actor=user, target=id, request=request)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error deleting PAP", e)

# ─────────────────────────────────────────────
# PAP Monitoring Endpoints
# ─────────────────────────────────────────────
@app.get("/api/monitoring")
def get_monitoring(
    pap_id: Optional[str] = None,
    quarter: Optional[str] = None,
    month: Optional[str] = None,
    user=Depends(verify_session),
    db: Session = Depends(get_db)
):
    query  = "SELECT pm.*, p.name AS pap_name FROM pap_monitoring pm LEFT JOIN paps p ON pm.pap_id = p.id WHERE 1=1"
    params = {}
    if pap_id:
        query += " AND pm.pap_id = :pap_id";  params["pap_id"]  = pap_id
    if quarter:
        query += " AND pm.quarter = :quarter"; params["quarter"] = quarter
    if month:
        query += " AND pm.month = :month";     params["month"]   = month
    query += " ORDER BY pm.sort_order, pm.deadline"
    rows = db.execute(text(query), params).fetchall()
    return [dict(r._mapping) for r in rows]

@app.post("/api/monitoring")
def add_activity(activity: ActivityCreate, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only SuperAdmin or RSSO can add activities.")
    _refuse_if_locked(db, _pap_year(db, activity.pap_id))
    try:
        new_id = _insert_activity(db, activity.pap_id, activity)
        db.commit()
        row = db.execute(text("SELECT * FROM pap_monitoring WHERE id = :id"), {"id": new_id}).fetchone()
        audit(db, "activity.added", actor=user, target=activity.pap_id, request=request)
        return {"success": True, "data": dict(row._mapping)}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error creating activity", e)

@app.post("/api/monitoring/bulk")
def add_activities_bulk(body: ActivityBulkCreate, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can import activities.")
    if not body.activities:
        raise HTTPException(status_code=400, detail="No activities provided.")
    _refuse_if_locked(db, _pap_year(db, body.pap_id))
    created = []
    try:
        rounds = _import_rounds(body.activities, lambda _row: body.pap_id)
        for act in body.activities:
            created.append(_insert_activity(db, body.pap_id, act))
        for (rp, period), (weight, domain) in rounds.items():
            _set_round(db, rp, period, weight, domain, user.id)
        db.commit()
        rows = db.execute(text("SELECT * FROM pap_monitoring WHERE pap_id = :pap_id ORDER BY sort_order, deadline"), {"pap_id": body.pap_id}).fetchall()
        audit(db, "activity.imported", actor=user, target=body.pap_id, request=request)
        return {"success": True, "count": len(created), "data": [dict(r._mapping) for r in rows]}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error importing activities", e)

@app.post("/api/monitoring/bulk-year")
def import_activities_for_year(body: ActivityYearImport, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    """
    Whole-year import: each row names its PAP. Rows are matched to that year's PAPs by
    name (ignoring case and extra spaces). If any row names a PAP that isn't in the year,
    or has an invalid rating type, nothing is imported.
    """
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can import activities.")
    year = _clean_year(body.year)
    _refuse_if_locked(db, year)
    if not body.rows:
        raise HTTPException(status_code=400, detail="No activities provided.")
    paps = db.execute(text("SELECT id, name FROM paps WHERE year = :y"), {"y": year}).fetchall()
    by_name = {" ".join((p.name or "").split()).lower(): p.id for p in paps}
    unknown = sorted({r.pap_name.strip() for r in body.rows
                      if " ".join(r.pap_name.split()).lower() not in by_name})
    if unknown:
        shown = ", ".join(unknown[:10]) + (f" and {len(unknown) - 10} more" if len(unknown) > 10 else "")
        raise HTTPException(status_code=400, detail=f"These PAPs aren't in {year}: {shown}. Add them first or fix the names.")
    per_pap = {}
    try:
        rounds = _import_rounds(body.rows, lambda row: by_name[" ".join(row.pap_name.split()).lower()])
        for row in body.rows:
            pap_id = by_name[" ".join(row.pap_name.split()).lower()]
            _insert_activity(db, pap_id, row)
            per_pap[pap_id] = per_pap.get(pap_id, 0) + 1
        for (rp, period), (weight, domain) in rounds.items():
            _set_round(db, rp, period, weight, domain, user.id)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error importing activities", e)
    audit(db, "activity.imported", actor=user, target=f"{year} ({len(body.rows)} activities)", request=request)
    return {"success": True, "count": len(body.rows), "paps": len(per_pap)}

@app.patch("/api/monitoring/{id}")
def patch_activity_template(id: str, body: ActivityPatch, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Update activity template fields (RSSO/SuperAdmin only)."""
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can edit activity templates.")
    _refuse_if_locked(db, _activity_year(db, id))
    fields = {k: v for k, v in {
        "output_deliverable": body.output_deliverable,
        "start_date": body.start_date,
        "deadline": body.deadline,
        "response_rate_fillable": body.response_rate_fillable,
        "activity_type": body.activity_type,
        "quarter": body.quarter,
        "month": body.month,
    }.items() if v is not None}
    if body.start_date is not None or body.deadline is not None:
        current = db.execute(
            text("SELECT start_date, deadline FROM pap_monitoring WHERE id = :id"), {"id": id}
        ).fetchone()
        if not current:
            raise HTTPException(status_code=404, detail="Activity not found")
        _check_date_range(
            body.start_date if body.start_date is not None else current.start_date,
            body.deadline if body.deadline is not None else current.deadline,
            "due",
        )
    # Rating type: merge what was sent with what is stored, then check the combination.
    rating_sent = any(v is not None for v in (
        body.rate_ipcr, body.rate_field_awards, body.fa_category, body.fa_output, body.monitoring_only))
    period_sent = any(v is not None for v in (body.activity_type, body.quarter, body.month))
    if rating_sent or period_sent:
        current = db.execute(text(
            "SELECT pap_id, activity_type, quarter, month, rate_ipcr, rate_field_awards, fa_category, fa_output, "
            "monitoring_only FROM pap_monitoring WHERE id = :id"
        ), {"id": id}).fetchone()
        if not current:
            raise HTTPException(status_code=404, detail="Activity not found")
        ipcr, fa, category, output, monitoring = _clean_rating_type(
            current.rate_ipcr if body.rate_ipcr is None else body.rate_ipcr,
            current.rate_field_awards if body.rate_field_awards is None else body.rate_field_awards,
            current.fa_category if body.fa_category is None else body.fa_category,
            current.fa_output if body.fa_output is None else body.fa_output,
            current.monitoring_only if body.monitoring_only is None else body.monitoring_only,
            strict=rating_sent,   # a date or period edit alone doesn't force tagging
        )
        period = _period_of(
            body.activity_type or current.activity_type,
            current.quarter if body.quarter is None else body.quarter,
            current.month if body.month is None else body.month,
        )
        _check_one_output(db, current.pap_id, period, output, exclude_id=id)
        if rating_sent:
            fields.update({"rate_ipcr": ipcr, "rate_field_awards": fa, "fa_category": category,
                           "fa_output": output, "monitoring_only": monitoring})
    if not fields:
        raise HTTPException(status_code=400, detail="No fields to update")
    set_clause = ", ".join(f"{k} = :{k}" for k in fields)
    before = db.execute(text("SELECT * FROM pap_monitoring WHERE id = :id"), {"id": id}).fetchone()
    fields["id"] = id
    try:
        if before:
            def rating_words(r):
                if r.get("monitoring_only"):
                    return "Monitoring only"
                parts = (["IPCR"] if r.get("rate_ipcr") else []) + (
                    [" · ".join(x for x in ("Field Awards", r.get("fa_category"), r.get("fa_output")) if x)]
                    if r.get("rate_field_awards") else [])
                return " + ".join(parts) or "Not set"
            old = dict(before._mapping)
            new = {**old, **{k: v for k, v in fields.items() if k != "id"}}
            changes = [(k, old.get(k), new.get(k)) for k in
                       ("output_deliverable", "start_date", "deadline", "activity_type", "month", "quarter", "response_rate_fillable")
                       if k in fields]
            if any(k in fields for k in ("rate_ipcr", "rate_field_awards", "fa_category", "fa_output", "monitoring_only")):
                changes.append(("rating_type", rating_words(old), rating_words(new)))
            _log_changes(db, user, before.pap_id, None, changes, activity_id=id, subject=before.output_deliverable)
        result = db.execute(text(f"UPDATE pap_monitoring SET {set_clause} WHERE id = :id"), fields)
        db.commit()
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Activity not found")
        row = db.execute(text("SELECT * FROM pap_monitoring WHERE id = :id"), {"id": id}).fetchone()
        audit(db, "activity.updated", actor=user, target=id, request=request)
        return {"success": True, "data": dict(row._mapping)}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error updating activity", e)

@app.put("/api/paps/{pap_id}/activity-order")
def reorder_activities(pap_id: str, body: ActivityOrder, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Save the order of a PAP's activities (RSSO/SuperAdmin). `ids` must list each of
    the PAP's activities exactly once. Pages show activities grouped by period, so the
    order only matters among activities of the same month, quarter or one-time group."""
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can reorder activities.")
    current = {r.id for r in db.execute(
        text("SELECT id FROM pap_monitoring WHERE pap_id = :pap_id"), {"pap_id": pap_id}
    ).fetchall()}
    if not current and not db.execute(text("SELECT 1 FROM paps WHERE id = :id"), {"id": pap_id}).fetchone():
        raise HTTPException(status_code=404, detail="PAP not found")
    if len(body.ids) != len(set(body.ids)) or set(body.ids) != current:
        raise HTTPException(status_code=409, detail="The activities changed since this page loaded. Refresh and try again.")
    try:
        for i, act_id in enumerate(body.ids):
            db.execute(text("UPDATE pap_monitoring SET sort_order = :i WHERE id = :id"), {"i": i, "id": act_id})
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the order", e)
    audit(db, "activity.reordered", actor=user, target=pap_id, request=request)
    return {"success": True}

@app.delete("/api/monitoring/{id}")
def delete_activity(id: str, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    if user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only SuperAdmin or RSSO can delete activities.")
    _refuse_if_locked(db, _activity_year(db, id))
    try:
        db.execute(text("DELETE FROM pap_monitoring WHERE id=:id"), {"id": id})
        db.commit()
        audit(db, "activity.deleted", actor=user, target=id, request=request)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error deleting activity", e)

# ─────────────────────────────────────────────
# PAP Submissions Endpoints (per-province)
# ─────────────────────────────────────────────
PSO_OFFICES = [
    "Davao del Norte", "Davao del Sur", "Davao Oriental",
    "Davao de Oro", "Davao Occidental",
]
# The regional focal person and alternate of a PAP are kept in pap_focal_persons
# under this office name. They are chosen from regional-office (RSSO) staff.
REGIONAL_FOCAL = "Regional"
RSSO_STAFF_OFFICES = ("ORD", "CRASD", "SOCD", "RSSO")
# Survey domains below a province. Davao City is a separate domain of some PAPs under
# Davao del Sur: its own tab, due dates and submissions, entered by Davao del Sur's
# accounts. Its scores are averaged with Davao del Sur's; it is never a sixth province.
DAVAO_CITY = "Davao City"
DOMAIN_PARENT = {DAVAO_CITY: "Davao del Sur"}
DOMAIN_OFFICES = PSO_OFFICES + [DAVAO_CITY]

def _province_of(office: Optional[str]) -> Optional[str]:
    """The province a province or domain belongs to (Davao City → Davao del Sur)."""
    return DOMAIN_PARENT.get(office, office)

def _user_offices(user) -> list:
    """The provinces and domains a PSO account works for: its office and its domains."""
    office = getattr(user, "office", None)
    if office not in PSO_OFFICES:
        return []
    return [office] + [d for d, p in DOMAIN_PARENT.items() if p == office]

def _pap_coverage(value) -> list:
    """Provinces and domains a PAP covers, in display order. NULL means the five provinces."""
    if not value:
        return list(PSO_OFFICES)
    try:
        items = json.loads(value) if isinstance(value, str) else list(value)
    except (ValueError, TypeError):
        return list(PSO_OFFICES)
    chosen = [o for o in DOMAIN_OFFICES if o in items]
    return chosen or list(PSO_OFFICES)

def _clean_coverage(items) -> Optional[str]:
    """Checks a PAP's provinces covered and returns what to store (NULL = the five provinces)."""
    items = list(dict.fromkeys(items or []))
    unknown = [o for o in items if o not in DOMAIN_OFFICES]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown province or domain: {', '.join(unknown)}")
    if not any(o in PSO_OFFICES for o in items):
        raise HTTPException(status_code=400, detail="Pick at least one province.")
    for domain, parent in DOMAIN_PARENT.items():
        if domain in items and parent not in items:
            raise HTTPException(status_code=400, detail=f"{domain} is part of {parent}: tick {parent} too.")
    if set(items) == set(PSO_OFFICES):
        return None
    return json.dumps([o for o in DOMAIN_OFFICES if o in items])

def _coverage_text(value) -> str:
    return ", ".join(_pap_coverage(value))

@app.get("/api/submissions")
def get_submissions(
    pap_id: str,
    user=Depends(verify_session),
    db: Session = Depends(get_db)
):
    """
    Return all pap_submissions rows for a given PAP.
    - RSSO/SuperAdmin: all offices.
    - PSO: only their own office.
    """
    if user.portal_role in ("SuperAdmin", "RSSO"):
        rows = db.execute(text("""
            SELECT ps.*
            FROM pap_submissions ps
            JOIN pap_monitoring pm ON ps.pap_monitoring_id = pm.id
            WHERE pm.pap_id = :pap_id
        """), {"pap_id": pap_id}).fetchall()
    else:
        # PSO sees only their province and its domains (Davao del Sur: also Davao City)
        offices = _user_offices(user) or ["-"]
        rows = db.execute(text("""
            SELECT ps.*
            FROM pap_submissions ps
            JOIN pap_monitoring pm ON ps.pap_monitoring_id = pm.id
            WHERE pm.pap_id = :pap_id AND ps.office IN :offices
        """).bindparams(bindparam("offices", expanding=True)), {"pap_id": pap_id, "offices": offices}).fetchall()
    return [dict(r._mapping) for r in rows]

@app.put("/api/submissions/{activity_id}/{office}")
def upsert_submission(
    activity_id: str,
    office: str,
    body: SubmissionUpsert,
    request: Request, user=Depends(verify_session),
    db: Session = Depends(get_db)
):
    """
    Create or update a province submission for one activity.
    - PSO can only update their own office, and only PSO fields.
    - RSSO/SuperAdmin can update any office and all fields.
    """
    is_rsso = user.portal_role in ("SuperAdmin", "RSSO")
    is_pso  = user.portal_role == "PSO"

    if not (is_rsso or is_pso):
        raise HTTPException(status_code=403, detail="Only PSO, RSSO or SuperAdmin accounts can record submissions.")
    if office not in DOMAIN_OFFICES:
        raise HTTPException(status_code=400, detail="Unknown province.")
    for label, value in (("actual start", body.actual_start), ("actual end", body.actual_submission),
                         ("province due start", body.due_start), ("province due end", body.due_end)):
        if value:
            try:
                date.fromisoformat(value)
            except ValueError:
                raise HTTPException(status_code=400, detail=f"The {label} date must be a valid date.")
    # Actual dates come as a pair: both set, or both cleared.
    if body.actual_start is not None or body.actual_submission is not None:
        if bool(body.actual_start) != bool(body.actual_submission):
            raise HTTPException(status_code=400, detail="Enter both the actual start and end dates (they may be the same day).")
        _check_date_range(body.actual_start, body.actual_submission, "actual")

    # PSO can only write their own province (and its domains, e.g. Davao City for Davao del Sur)
    if is_pso and _province_of(office) != user.office:
        raise HTTPException(status_code=403, detail="PSO can only submit for their own office.")

    # Verify activity exists
    act = db.execute(text("""
        SELECT pm.id, pm.response_rate_fillable, pm.rate_field_awards, pm.fa_category, pm.fa_output,
               pm.deadline, p.year, p.offices
        FROM pap_monitoring pm JOIN paps p ON p.id = pm.pap_id WHERE pm.id = :id
    """), {"id": activity_id}).fetchone()
    if not act:
        raise HTTPException(status_code=404, detail="Activity not found")
    if office not in _pap_coverage(act.offices):
        raise HTTPException(status_code=400, detail=f"This PAP doesn't cover {office}.")
    _refuse_if_locked(db, act.year)
    settings = _rating_settings(db, act.year)["settings"]
    current = db.execute(text(
        "SELECT actual_start, actual_submission, nr_topics, df_error_pct, df_error_count, extension_date, due_start, due_end, "
        "est_quantity, est_standards FROM pap_submissions WHERE pap_monitoring_id = :aid AND office = :office"
    ), {"aid": activity_id, "office": office}).fetchone()
    sent = body.model_fields_set

    # The province's own due dates (RSSO/SuperAdmin only). Both set, or both cleared.
    due_fields: dict = {}
    if "due_start" in sent or "due_end" in sent:
        ds, de = (body.due_start or None), (body.due_end or None)
        if bool(ds) != bool(de):
            raise HTTPException(status_code=400, detail="Enter both the province's due start and end dates, or clear both.")
        if ds:
            _check_date_range(ds, de, "province due")
        def _d(v):
            return str(v)[:10] if v else None
        if ds != _d(current.due_start if current else None) or de != _d(current.due_end if current else None):
            if not is_rsso:
                raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can set a province's own due dates.")
            due_fields = {"due_start": ds, "due_end": de}
    # The due end date that applies to this province: its own, or the regional one.
    if "due_end" in due_fields:
        effective_deadline = _to_date(due_fields["due_end"]) if due_fields["due_end"] else _to_date(act.deadline)
    else:
        effective_deadline = _to_date(current.due_end) if current and current.due_end else _to_date(act.deadline)

    # Field Awards score inputs: checked against the deliverable's tag, then against the
    # permissions grid. Only a change is checked against the grid, so a form that sends a
    # value back unchanged still saves its other fields.
    score_fields: dict = {}
    household = bool(act.rate_field_awards) and act.fa_category == "Household"
    if "nr_topics" in sent:
        if not (household and act.fa_output == "NR") and body.nr_topics:
            raise HTTPException(status_code=400, detail="Topics covered are only for a Household Narrative Report.")
        topics = None
        if body.nr_topics is not None:
            count = len(settings["household"]["nr_topics"])
            if any(i < 0 or i >= count for i in body.nr_topics):
                raise HTTPException(status_code=400, detail="Unknown topic. Reload the page and try again.")
            topics = json.dumps(sorted(set(body.nr_topics)))
        if topics != (current.nr_topics if current else None):
            if not _may_edit(user, settings, "nr_topics"):
                raise HTTPException(status_code=403, detail="Your account can't change the topics covered for this year.")
            score_fields["nr_topics"] = topics
    for key in ("df_error_pct", "df_error_count"):
        if key in sent:
            value = getattr(body, key)
            if value is not None and not (household and act.fa_output == "DF"):
                raise HTTPException(status_code=400, detail="Error rates are only for Household Data Files.")
            old = getattr(current, key) if current else None
            if (None if value is None else float(value)) != (None if old is None else float(old)):
                if not _may_edit(user, settings, "error_rate"):
                    raise HTTPException(status_code=403, detail="Your account can't change error rates for this year.")
                score_fields[key] = value
    rubric = _rubric_conf(settings, _est_family(act.fa_output)) if (
        act.rate_field_awards and act.fa_category == "Establishment") else None
    crops = rubric is not None
    if "est_quantity" in sent:
        if body.est_quantity and not crops:
            raise HTTPException(status_code=400, detail="Documents submitted are only for Establishment rubric deliverables (crops, LPS:E, LaPAD).")
        if body.est_quantity != (current.est_quantity if current else None):
            if not _may_edit(user, settings, "est_quantity"):
                raise HTTPException(status_code=403, detail="Your account can't change documents submitted for this year.")
            score_fields["est_quantity"] = body.est_quantity
    if "est_standards" in sent:
        if body.est_standards is not None and not crops:
            raise HTTPException(status_code=400, detail="Standards met are only for Establishment rubric deliverables (crops, LPS:E, LaPAD).")
        met = None
        if body.est_standards is not None:
            count = len(rubric["standards"])
            if any(i < 0 or i >= count for i in body.est_standards):
                raise HTTPException(status_code=400, detail="Unknown standard. Reload the page and try again.")
            met = json.dumps(sorted(set(body.est_standards)))
        if met != (current.est_standards if current else None):
            if not _may_edit(user, settings, "est_standards"):
                raise HTTPException(status_code=403, detail="Your account can't change standards met for this year.")
            score_fields["est_standards"] = met
    if "extension_date" in sent:
        ext = body.extension_date or None
        if ext:
            if not act.rate_field_awards:
                raise HTTPException(status_code=400, detail="Extensions are only for deliverables rated for Field Awards.")
            try:
                ext_d = date.fromisoformat(ext)
            except ValueError:
                raise HTTPException(status_code=400, detail="The extension must be a valid date.")
            if effective_deadline and ext_d <= effective_deadline:
                raise HTTPException(status_code=400, detail="An extension must be later than the due end date.")
        old = str(current.extension_date)[:10] if current and current.extension_date else None
        if ext != old:
            if not _may_edit(user, settings, "extension"):
                raise HTTPException(status_code=403, detail="Your account can't approve extensions for this year.")
            score_fields["extension_date"] = ext

    # Actual dates follow the year's permissions grid. Only a change is checked, so a
    # form that sends the dates back unchanged still saves its other fields.
    if body.actual_start is not None or body.actual_submission is not None:
        def _norm(v):
            return str(v)[:10] if v else ""
        changed = (
            (body.actual_start is not None and _norm(body.actual_start) != _norm(current.actual_start if current else None))
            or (body.actual_submission is not None and _norm(body.actual_submission) != _norm(current.actual_submission if current else None))
        )
        if changed and not _may_edit(user, settings, "actual_dates"):
            raise HTTPException(status_code=403, detail="Your account can't change actual dates for this year. Ask a SuperAdmin.")

    # Build the field set based on role
    fields: dict = {}
    # PSO fields
    if is_pso or is_rsso:
        if body.actual_submission is not None:
            fields["actual_submission"] = body.actual_submission or None
        if body.actual_start is not None:
            fields["actual_start"] = body.actual_start or None
        if body.pso_remarks is not None:
            fields["pso_remarks"] = body.pso_remarks or None
        if act.response_rate_fillable and body.response_rate is not None:
            fields["response_rate"] = body.response_rate
    # RSSO-only fields
    if is_rsso:
        if body.rsso_remarks is not None:
            fields["rsso_remarks"] = body.rsso_remarks or None
    fields.update(score_fields)
    fields.update(due_fields)

    try:
        existing = db.execute(
            text("SELECT * FROM pap_submissions WHERE pap_monitoring_id = :aid AND office = :office"),
            {"aid": activity_id, "office": office}
        ).fetchone()
        info = db.execute(text("SELECT pap_id, output_deliverable FROM pap_monitoring WHERE id = :id"),
                          {"id": activity_id}).fetchone()
        changes = []
        for k, v in fields.items():
            old = getattr(existing, k, None) if existing else None
            if k == "nr_topics":
                if (old or None) != (v or None):
                    changes.append((k, _topics_text(old, settings), _topics_text(v, settings)))
            elif k == "est_standards":
                if (old or None) != (v or None):
                    names = rubric["standards"] if rubric else []
                    changes.append((k, _standards_text(old, names), _standards_text(v, names)))
            elif k == "est_quantity":
                changes.append((k, EST_QUANTITY_TEXT.get(old or "all"), EST_QUANTITY_TEXT.get(v or "all")))
            elif k in ("response_rate", "df_error_pct"):
                changes.append((k, None if old is None else float(old), None if v is None else float(v)))
            else:
                changes.append((k, old, v))
        _log_changes(db, user, info.pap_id, office, changes, activity_id=activity_id, subject=info.output_deliverable)

        if existing:
            if fields:
                set_clause = ", ".join(f"{k} = :{k}" for k in fields)
                fields["aid"] = activity_id
                fields["office"] = office
                db.execute(
                    text(f"UPDATE pap_submissions SET {set_clause} WHERE pap_monitoring_id = :aid AND office = :office"),
                    fields
                )
        else:
            new_id = str(uuid.uuid4())
            fields["id"] = new_id
            fields["pap_monitoring_id"] = activity_id
            fields["office"] = office
            cols   = ", ".join(fields.keys())
            vals   = ", ".join(f":{k}" for k in fields)
            db.execute(text(f"INSERT INTO pap_submissions ({cols}) VALUES ({vals})"), fields)

        db.commit()
        row = db.execute(
            text("SELECT * FROM pap_submissions WHERE pap_monitoring_id = :aid AND office = :office"),
            {"aid": activity_id, "office": office}
        ).fetchone()
        audit(db, "submission.saved", actor=user, target=f"{activity_id}/{office}", request=request)
        return {"success": True, "data": dict(row._mapping)}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error upserting submission", e)

# ─────────────────────────────────────────────
# Copy a year's PAPs to another year
# ─────────────────────────────────────────────
def _shift_years(d, years: int):
    """Same day and month, `years` later. 29 February becomes 28 February."""
    if d is None:
        return None
    d = _to_date(d)
    try:
        return d.replace(year=d.year + years)
    except ValueError:
        return d.replace(year=d.year + years, day=28)

@app.post("/api/paps/copy-year")
def copy_paps_to_year(body: PapCopyYear, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """
    Copy PAPs of from_year into to_year, with their Service, activities and focal persons.
    With pap_ids, only those PAPs are copied; without it, every PAP of from_year is.
    Deadlines move by the number of years between the two. Submissions are not copied.
    PAPs whose name already exists in to_year are skipped, so running it twice is safe.
    """
    from_year = _clean_year(body.from_year)
    to_year = _clean_year(body.to_year)
    if from_year == to_year:
        raise HTTPException(status_code=400, detail="Choose two different years.")
    _refuse_if_locked(db, to_year)
    shift = to_year - from_year

    source = db.execute(text("SELECT * FROM paps WHERE year = :y ORDER BY name"), {"y": from_year}).fetchall()
    if not source:
        raise HTTPException(status_code=404, detail=f"There are no PAPs in {from_year} to copy.")
    if body.pap_ids is not None:
        wanted = set(body.pap_ids)
        if not wanted:
            raise HTTPException(status_code=400, detail="Pick at least one PAP to copy.")
        source_ids = {p.id for p in source}
        if wanted - source_ids:
            raise HTTPException(status_code=400, detail=f"Some of the selected PAPs are not in {from_year}.")
        source = [p for p in source if p.id in wanted]
    existing = {
        (r.name or "").strip().lower()
        for r in db.execute(text("SELECT name FROM paps WHERE year = :y"), {"y": to_year}).fetchall()
    }

    copied, skipped, activities_copied = [], [], 0
    try:
        for pap in source:
            if (pap.name or "").strip().lower() in existing:
                skipped.append(pap.name)
                continue
            new_pap_id = str(uuid.uuid4())
            db.execute(
                text("INSERT INTO paps (id, name, service, year, workload_enabled, workload_uniform, sample_label, fa_weight, "
                     "offices, est_included, est_weight, count_columns) "
                     "VALUES (:id, :name, :service, :year, :we, :wu, :sl, :fw, :of, :ei, :ew, :cc)"),
                {"id": new_pap_id, "name": pap.name, "service": pap.service, "year": to_year,
                 "we": bool(getattr(pap, "workload_enabled", False)),
                 "wu": bool(getattr(pap, "workload_uniform", True)),
                 "sl": getattr(pap, "sample_label", None),
                 "fw": getattr(pap, "fa_weight", None),
                 "of": getattr(pap, "offices", None),
                 "ei": bool(getattr(pap, "est_included", False)),
                 "ew": getattr(pap, "est_weight", None),
                 "cc": getattr(pap, "count_columns", None)},
            )
            acts = db.execute(
                text("SELECT * FROM pap_monitoring WHERE pap_id = :pid ORDER BY sort_order, deadline"), {"pid": pap.id}
            ).fetchall()
            for act in acts:
                _insert_activity(
                    db, new_pap_id, act,
                    deadline=_shift_years(act.deadline, shift),
                    start_date=_shift_years(act.start_date or act.deadline, shift),
                )
                activities_copied += 1
            db.execute(text("""
                INSERT INTO pap_focal_persons (pap_id, office, focal_id, alternate_id)
                SELECT :new_id, office, focal_id, alternate_id FROM pap_focal_persons WHERE pap_id = :old_id
            """), {"new_id": new_pap_id, "old_id": pap.id})
            db.execute(text("""
                INSERT INTO pap_rounds (pap_id, period, weight, domain, updated_by)
                SELECT :new_id, period, weight, domain, :by FROM pap_rounds WHERE pap_id = :old_id
            """), {"new_id": new_pap_id, "old_id": pap.id, "by": user.id})
            copied.append(pap.name)
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error copying PAPs", e)

    audit(db, "pap.copied", actor=user, target=f"{from_year} → {to_year}", request=request)
    return {
        "success": True,
        "from_year": from_year,
        "to_year": to_year,
        "copied": copied,
        "skipped": skipped,
        "activities_copied": activities_copied,
    }

# ─────────────────────────────────────────────
# Focal Persons (per PAP, per province)
# ─────────────────────────────────────────────
FOCAL_SELECT = """
    SELECT fp.pap_id, fp.office, fp.focal_id, fp.alternate_id,
           f.name AS focal_name, a.name AS alternate_name
    FROM pap_focal_persons fp
    LEFT JOIN personnel f ON f.id = fp.focal_id
    LEFT JOIN personnel a ON a.id = fp.alternate_id
"""

@app.get("/api/focal-persons")
def get_all_focal_persons(user=Depends(verify_session), db: Session = Depends(get_db)):
    """All focal person assignments, for every PAP and province."""
    rows = db.execute(text(FOCAL_SELECT + " ORDER BY fp.pap_id, fp.office")).fetchall()
    return [dict(r._mapping) for r in rows]

@app.get("/api/paps/{pap_id}/focal-persons")
def get_pap_focal_persons(pap_id: str, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Focal and alternate for each province of one PAP, then the regional pair
    (office "Regional"). Those with no assignment have nulls."""
    rows = db.execute(text(FOCAL_SELECT + " WHERE fp.pap_id = :pap_id"), {"pap_id": pap_id}).fetchall()
    by_office = {r.office: dict(r._mapping) for r in rows}
    pap = db.execute(text("SELECT offices FROM paps WHERE id = :id"), {"id": pap_id}).fetchone()
    # Domains (Davao City) have their own pair when the PAP covers them.
    domains = [o for o in _pap_coverage(pap.offices if pap else None) if o in DOMAIN_PARENT]
    return [
        by_office.get(office, {
            "pap_id": pap_id, "office": office,
            "focal_id": None, "alternate_id": None,
            "focal_name": None, "alternate_name": None,
        })
        for office in [*PSO_OFFICES, *domains, REGIONAL_FOCAL]
    ]

@app.put("/api/paps/{pap_id}/focal-persons/{office}")
def set_pap_focal_persons(
    pap_id: str,
    office: str,
    body: FocalAssignment,
    request: Request, user=Depends(verify_session),
    db: Session = Depends(get_db),
):
    """Set (or clear) the focal and alternate for one province of a PAP, or the
    regional pair (office "Regional").
    SuperAdmin/RSSO: any province and the regional pair. PSO: their own province only."""
    regional = office == REGIONAL_FOCAL
    if office not in DOMAIN_OFFICES and not regional:
        raise HTTPException(status_code=400, detail=f"Unknown province: {office}")
    # A domain (Davao City) belongs to its province: its focal persons are that province's staff.
    province = _province_of(office)
    if regional and user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Only RSSO or SuperAdmin can set the regional focal persons.")
    if user.portal_role == "PSO":
        # Any PSO account may set its own province's focal persons; changes go in the history.
        if user.office != province:
            raise HTTPException(status_code=403, detail="PSO accounts can only set focal persons for their own province.")
    elif user.portal_role not in ("SuperAdmin", "RSSO"):
        raise HTTPException(status_code=403, detail="Permission denied.")
    pap_row = db.execute(text("SELECT id, offices FROM paps WHERE id = :id"), {"id": pap_id}).fetchone()
    if not pap_row:
        raise HTTPException(status_code=404, detail="PAP not found")
    if office in DOMAIN_PARENT and office not in _pap_coverage(pap_row.offices):
        raise HTTPException(status_code=400, detail=f"This PAP doesn't cover {office}. Tick it under Provinces covered first.")

    focal_id = body.focal_id or None
    alternate_id = body.alternate_id or None
    if focal_id and alternate_id and focal_id == alternate_id:
        raise HTTPException(status_code=400, detail="The focal and alternate must be different people.")
    for label, staff_id in (("Focal person", focal_id), ("Alternate", alternate_id)):
        if staff_id:
            staff = db.execute(
                text("SELECT office FROM personnel WHERE id = :id"), {"id": staff_id}
            ).fetchone()
            if not staff:
                raise HTTPException(status_code=400, detail=f"{label} was not found in the directory.")
            if regional and staff.office not in RSSO_STAFF_OFFICES:
                raise HTTPException(status_code=400, detail=f"{label} must be regional office staff (ORD, CRASD or SOCD).")
            if not regional and staff.office != province:
                raise HTTPException(status_code=400, detail=f"{label} must be a staff member of {province}.")

    try:
        before = db.execute(text(FOCAL_SELECT + " WHERE fp.pap_id = :pap_id AND fp.office = :office"),
                            {"pap_id": pap_id, "office": office}).fetchone()
        names = {r.id: r.name for r in db.execute(
            text("SELECT id, name FROM personnel WHERE id IN (:a, :b)"),
            {"a": focal_id or "-", "b": alternate_id or "-"}).fetchall()}
        _log_changes(db, user, pap_id, None if regional else office, [
            ("focal", before.focal_name if before else None, names.get(focal_id)),
            ("alternate", before.alternate_name if before else None, names.get(alternate_id)),
        ], subject="Regional focal persons" if regional else f"Focal persons · {office}")
        if not focal_id and not alternate_id:
            db.execute(
                text("DELETE FROM pap_focal_persons WHERE pap_id = :pap_id AND office = :office"),
                {"pap_id": pap_id, "office": office},
            )
        else:
            params = {"pap_id": pap_id, "office": office, "focal_id": focal_id, "alternate_id": alternate_id}
            exists = db.execute(
                text("SELECT 1 FROM pap_focal_persons WHERE pap_id = :pap_id AND office = :office"), params
            ).fetchone()
            if exists:
                db.execute(text("""
                    UPDATE pap_focal_persons SET focal_id = :focal_id, alternate_id = :alternate_id
                    WHERE pap_id = :pap_id AND office = :office
                """), params)
            else:
                db.execute(text("""
                    INSERT INTO pap_focal_persons (pap_id, office, focal_id, alternate_id)
                    VALUES (:pap_id, :office, :focal_id, :alternate_id)
                """), params)
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error saving focal persons", e)

    row = db.execute(
        text(FOCAL_SELECT + " WHERE fp.pap_id = :pap_id AND fp.office = :office"),
        {"pap_id": pap_id, "office": office},
    ).fetchone()
    data = dict(row._mapping) if row else {
        "pap_id": pap_id, "office": office, "focal_id": None, "alternate_id": None,
        "focal_name": None, "alternate_name": None,
    }
    audit(db, "focal.set", actor=user, target=f"{pap_id}/{office}", request=request)
    return {"success": True, "data": data}

# ─────────────────────────────────────────────
# Ratings
# The old ratings (Quantity entered by RSSO, Quality from the response rate,
# Timeliness from the submission date) were retired in Dec 2026. Field Awards
# ratings come next, IPCR ratings later. Until then only the per-year switch
# that shows or hides ratings from PSO accounts remains.
# ─────────────────────────────────────────────
MANILA_TZ = timezone(timedelta(hours=8))

def _to_date(value):
    if value is None or isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])

def _mean(values):
    vals = [v for v in values if v is not None]
    if not vals:
        return None
    return sum(vals) / len(vals)

def _r2(value):
    return None if value is None else round(value + 1e-9, 2)

@app.get("/api/rating-settings/{year}")
def get_rating_settings(year: int, user=Depends(verify_session), db: Session = Depends(get_db)):
    """A year's rating settings, permissions and lock (any signed-in account: pages
    need the permissions and the lock to show the right controls)."""
    year = _clean_year(year)
    info = _rating_settings(db, year)
    return {"year": year, **info}

@app.put("/api/rating-settings/{year}")
def save_rating_settings(year: int, body: RatingSettingsBody, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Save a year's rating settings (SuperAdmin/RSSO). Refused while the year is
    locked. Only SuperAdmin can give RSSO an editing permission it didn't have."""
    year = _clean_year(year)
    _refuse_if_locked(db, year)
    data = _check_rating_settings(body)
    current = _rating_settings(db, year)["settings"]
    if user.portal_role != "SuperAdmin":
        for key, perm in data["permissions"].items():
            if perm["rsso"] and not current["permissions"].get(key, {}).get("rsso"):
                raise HTTPException(
                    status_code=403,
                    detail=f"Only SuperAdmin can let RSSO edit {PERMISSION_LABELS.get(key, key)}.",
                )
    try:
        params = {"y": year, "d": json.dumps(data), "by": user.id}
        if db.execute(text("SELECT 1 FROM rating_settings WHERE year = :y"), {"y": year}).fetchone():
            db.execute(text("UPDATE rating_settings SET data = :d, updated_by = :by WHERE year = :y"), params)
        else:
            db.execute(text("INSERT INTO rating_settings (year, data, updated_by) VALUES (:y, :d, :by)"), params)
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the rating settings", e)
    audit(db, "rating_settings.saved", actor=user, target=str(year), request=request)
    return {"year": year, **_rating_settings(db, year)}

def _year_rounds(db, year: int) -> list:
    """The year's Field Awards Household rounds: each PAP + period with a tagged Narrative
    Report or Data Files deliverable, with its weight and survey domain."""
    acts = db.execute(text("""
        SELECT pm.id, pm.pap_id, p.name AS pap_name, pm.activity_type, pm.quarter, pm.month,
               pm.output_deliverable, pm.deadline, pm.fa_output
        FROM pap_monitoring pm JOIN paps p ON p.id = pm.pap_id
        WHERE p.year = :y AND pm.rate_field_awards AND pm.fa_category = 'Household' AND pm.fa_output IS NOT NULL
    """), {"y": year}).fetchall()
    saved = {
        (r.pap_id, r.period): r
        for r in db.execute(text("""
            SELECT r.pap_id, r.period, r.weight, r.domain FROM pap_rounds r
            JOIN paps p ON p.id = r.pap_id WHERE p.year = :y
        """), {"y": year}).fetchall()
    }
    rounds = {}
    for a in acts:
        period = _period_of(a.activity_type, a.quarter, a.month)
        key = (a.pap_id, period)
        if key not in rounds:
            s = saved.get(key)
            rounds[key] = {
                "pap_id": a.pap_id, "pap_name": a.pap_name, "period": period,
                "weight": float(s.weight) if s and s.weight is not None else None,
                "domain": s.domain if s else None,
                "nr": None, "df": None,
            }
        rounds[key][a.fa_output.lower()] = {
            "id": a.id, "output_deliverable": a.output_deliverable,
            "deadline": a.deadline.isoformat() if a.deadline else None,
        }
    order = {p: i for i, p in enumerate(PERIOD_ORDER)}
    return sorted(rounds.values(), key=lambda r: ((r["pap_name"] or "").lower(), order.get(r["period"], 99)))

def _year_pap_weights(db, year: int, rounds: list) -> list:
    """Each PAP that has Household rounds, with its weight (share of the 100)."""
    ids = list(dict.fromkeys(r["pap_id"] for r in rounds))
    if not ids:
        return []
    rows = {
        r.id: r for r in db.execute(text("SELECT id, name, fa_weight FROM paps WHERE year = :y"), {"y": year}).fetchall()
    }
    return [
        {"pap_id": i, "pap_name": rows[i].name,
         "weight": float(rows[i].fa_weight) if rows[i].fa_weight is not None else None}
        for i in ids if i in rows
    ]

@app.get("/api/rating-rounds/{year}")
def get_rating_rounds(year: int, user=Depends(verify_session), db: Session = Depends(get_db)):
    year = _clean_year(year)
    rounds = _year_rounds(db, year)
    return {"year": year, "rounds": rounds, "paps": _year_pap_weights(db, year, rounds),
            "locked": _year_locked(db, year)}

@app.put("/api/rating-pap-weights/{year}")
def save_rating_pap_weights(year: int, body: PapWeightsUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Save each PAP's share of the Field Awards Household rating (RSSO/SuperAdmin)."""
    year = _clean_year(year)
    _refuse_if_locked(db, year)
    ids = {r.id for r in db.execute(text("SELECT id FROM paps WHERE year = :y"), {"y": year}).fetchall()}
    try:
        for p in body.paps:
            if p.pap_id not in ids:
                raise HTTPException(status_code=400, detail="Some PAPs are no longer in this year. Reload the page and try again.")
            db.execute(text("UPDATE paps SET fa_weight = :w WHERE id = :id"), {"w": p.weight, "id": p.pap_id})
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the PAP weights", e)
    audit(db, "rating_pap_weights.saved", actor=user, target=str(year), request=request)
    return get_rating_rounds(year, user, db)

# Suggested Establishment PAP weights: the 2026 PSA Awards PO weights (Category I,
# Establishment-Based Surveys and Administrative Data). Matched on the PAP's name, first
# match wins, so the more specific patterns come first.
EST_PO_WEIGHTS = [
    ("LaPAD",    r"\blapad\b|livestock and poultry administrative", 5),
    ("LPS:E",    r"\blps\s*:?\s*e\b|livestock and poultry survey", 9),
    ("PPS:E",    r"\bpps\s*:\s*e\b|palay production survey", 1),
    ("CPS:E",    r"\bcps\s*:\s*e\b|corn production survey", 1),
    ("MPCSRS:E", r"\bmpcsrs\b|palay and corn situation", 1),
    ("CrPS:E",   r"\bcrps\b|crops? production survey", 5),
    ("RCSS:C",   r"\brcss\b|stocks survey", 5),
    ("QSPBI",    r"\bqspbi\b|quarterly survey of philippine business", 10),
    ("ASPBI",    r"\baspbi\b|annual survey of philippine business", 10),
    ("STEP",     r"\bstep\b|tourism establishments", 10),
    ("MISSI",    r"\bmissi\b|monthly integrated survey of selected", 5),
    ("PPS",      r"\bpps\b|producer price survey", 5),
    ("Price",    r"price survey|\bcpi\b|\bwpi\b|\brpi\b|retail price|wholesale price|price collection", 15),
    ("CFS",      r"\bcfs\b|commodity flow", 5),
    ("IMTS",     r"\bimts\b|international merchandise trade", 3),
    ("DTS",      r"\bdts\b|domestic trade", 5),
    ("BP",       r"building permit|construction statistics", 5),
]

def _est_suggestion(name: Optional[str]):
    low = (name or "").lower()
    for code, pattern, weight in EST_PO_WEIGHTS:
        if re.search(pattern, low):
            return code, weight
    return None, None

def _est_weights(db, year: int) -> list:
    rows = db.execute(text(
        "SELECT id, name, service, offices, est_included, est_weight FROM paps WHERE year = :y ORDER BY name"
    ), {"y": year}).fetchall()
    tagged = {
        r.pap_id: r.n for r in db.execute(text("""
            SELECT pm.pap_id, COUNT(*) AS n FROM pap_monitoring pm JOIN paps p ON p.id = pm.pap_id
            WHERE p.year = :y AND pm.rate_field_awards AND pm.fa_category = 'Establishment'
            GROUP BY pm.pap_id
        """), {"y": year}).fetchall()
    }
    out = []
    for r in rows:
        code, weight = _est_suggestion(r.name)
        out.append({
            "pap_id": r.id, "pap_name": r.name, "service": r.service,
            "offices": _pap_coverage(r.offices),
            "included": bool(r.est_included),
            "weight": float(r.est_weight) if r.est_weight is not None else None,
            "suggested_code": code, "suggested_weight": weight,
            "establishment_deliverables": int(tagged.get(r.id, 0)),
        })
    return out

@app.get("/api/rating-est-weights/{year}")
def get_est_weights(year: int, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Every PAP of the year, with whether it counts toward Field Awards Establishment and its weight."""
    year = _clean_year(year)
    return {"year": year, "paps": _est_weights(db, year), "locked": _year_locked(db, year)}

@app.put("/api/rating-est-weights/{year}")
def save_est_weights(year: int, body: EstWeightsUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Choose the PAPs in Field Awards Establishment and their weights (RSSO/SuperAdmin).
    The included PAPs' weights must add up to 100."""
    year = _clean_year(year)
    _refuse_if_locked(db, year)
    ids = {r.id for r in db.execute(text("SELECT id FROM paps WHERE year = :y"), {"y": year}).fetchall()}
    included = [p for p in body.paps if p.included]
    if any(p.weight is None or p.weight <= 0 for p in included):
        raise HTTPException(status_code=400, detail="Give every included PAP a weight above 0.")
    total = sum(p.weight for p in included)
    if included and abs(total - 100) > 0.01:
        raise HTTPException(status_code=400, detail=f"The included PAPs' weights add up to {total:g}; they must add up to 100.")
    try:
        for p in body.paps:
            if p.pap_id not in ids:
                raise HTTPException(status_code=400, detail="Some PAPs are no longer in this year. Reload the page and try again.")
            db.execute(text("UPDATE paps SET est_included = :i, est_weight = :w WHERE id = :id"),
                       {"i": p.included, "w": p.weight, "id": p.pap_id})
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the Establishment PAPs", e)
    audit(db, "rating_est_weights.saved", actor=user, target=str(year), request=request)
    return get_est_weights(year, user, db)

@app.put("/api/rating-rounds/{year}")
def save_rating_rounds(year: int, body: RoundsUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Save round weights and survey domains (RSSO/SuperAdmin). Only rounds that exist
    in the year (a PAP + period with a tagged NR or DF) can be saved."""
    year = _clean_year(year)
    _refuse_if_locked(db, year)
    existing = {(r["pap_id"], r["period"]) for r in _year_rounds(db, year)}
    try:
        for r in body.rounds:
            if (r.pap_id, r.period) not in existing:
                raise HTTPException(status_code=400, detail="Some rounds are no longer in this year. Reload the page and try again.")
            _set_round(db, r.pap_id, r.period, r.weight, _clean_domain(r.domain), user.id)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the rounds", e)
    audit(db, "rating_rounds.saved", actor=user, target=str(year), request=request)
    return {"year": year, "rounds": _year_rounds(db, year), "locked": False}

# ─────────────────────────────────────────────
# Workload: settings per PAP (RSSO/SuperAdmin, on Rating Settings) and figures per
# PAP, province and period (PSO for their province, RSSO, SuperAdmin — per the
# year's permissions grid, "workload" row).
# ─────────────────────────────────────────────
# ─────────────────────────────────────────────
# Change history (who changed what, from what to what, when)
# ─────────────────────────────────────────────
CHANGE_LABELS = {
    "actual_start": "Actual start date", "actual_submission": "Actual end date",
    "pso_remarks": "PSO remarks", "rsso_remarks": "RSSO remarks", "response_rate": "Response rate (%)",
    "nr_topics": "Topics covered", "df_error_pct": "Error rate (%)", "df_error_count": "Samples with errors",
    "extension_date": "Approved extension", "workload": "Workload", "responded": "Responded",
    "focal": "Focal person", "alternate": "Alternate focal person",
    "output_deliverable": "Deliverable name", "start_date": "Due start date", "deadline": "Due end date",
    "activity_type": "Frequency", "month": "Month", "quarter": "Quarter",
    "response_rate_fillable": "Needs response rate", "rating_type": "Rated for",
    "due_start": "Province due start date", "due_end": "Province due end date",
    "coverage": "Provinces covered",
    "est_quantity": "Documents submitted", "est_standards": "Standards met",
}
EST_QUANTITY_TEXT = {"all": "All required documents", "half": "50% or more", "less": "Less than 50%"}

def _standards_text(value, names: list) -> str:
    """est_standards as words: null means every standard met (the default)."""
    if value is None:
        return "all met (default)"
    try:
        idx = [i for i in json.loads(value) if isinstance(i, int)]
    except (ValueError, TypeError):
        return str(value)
    picked = [names[i] for i in idx if 0 <= i < len(names)]
    return f"{len(picked)} of {len(names)}" + (f": {'; '.join(picked)}" if picked else "")

def _change_text(value) -> Optional[str]:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, (date, datetime)):
        return value.isoformat()[:10]
    if isinstance(value, float):
        return f"{value:g}"
    return str(value)[:500]

def _topics_text(value, settings) -> str:
    """nr_topics as words: null means every topic (the default)."""
    names = settings["household"]["nr_topics"] if settings else []
    if value is None:
        return "all topics (default)"
    try:
        idx = [i for i in json.loads(value) if isinstance(i, int)]
    except (ValueError, TypeError):
        return str(value)
    picked = [names[i] for i in idx if 0 <= i < len(names)]
    return f"{len(picked)} of {len(names)}" + (f": {'; '.join(picked)}" if picked else "")

def _log_changes(db, user, pap_id: str, office: Optional[str], changes: list,
                 activity_id: Optional[str] = None, subject: Optional[str] = None) -> None:
    """Adds one history row per (field, old, new) whose value really changed. Runs in
    the caller's transaction, so it is saved (or not) with the change itself."""
    for field, old, new in changes:
        o, n = _change_text(old), _change_text(new)
        if o == n:
            continue
        db.execute(text("""
            INSERT INTO pap_changes (at, pap_id, office, activity_id, subject, field, old_value, new_value, actor_id, actor_name)
            VALUES (:at, :pap_id, :office, :aid, :subject, :field, :old, :new, :actor_id, :actor_name)
        """), {
            "at": datetime.utcnow().replace(microsecond=0), "pap_id": pap_id, "office": office,
            "aid": activity_id, "subject": (subject or None) and subject[:500],
            "field": CHANGE_LABELS.get(field, field)[:64], "old": o, "new": n,
            "actor_id": getattr(user, "id", None), "actor_name": getattr(user, "name", None),
        })

@app.get("/api/paps/{pap_id}/changes")
def get_pap_changes(pap_id: str, office: Optional[str] = None, limit: int = 300,
                    user=Depends(verify_session), db: Session = Depends(get_db)):
    """A PAP's change history, newest first: one province's changes plus changes to the
    PAP itself. PSO accounts see their own province only."""
    if not db.execute(text("SELECT 1 FROM paps WHERE id = :id"), {"id": pap_id}).fetchone():
        raise HTTPException(status_code=404, detail="PAP not found")
    if user.portal_role == "PSO":
        office = office if office in _user_offices(user) else user.office
    elif user.portal_role not in ("RSSO", "SuperAdmin"):
        raise HTTPException(status_code=403, detail="Not allowed.")
    limit = max(1, min(int(limit), 1000))
    q = "SELECT id, at, office, activity_id, subject, field, old_value, new_value, actor_name FROM pap_changes WHERE pap_id = :p"
    params = {"p": pap_id, "limit": limit}
    if office:
        q += " AND (office = :o OR office IS NULL)"
        params["o"] = office
    q += " ORDER BY at DESC, id DESC LIMIT :limit"
    rows = db.execute(text(q), params).fetchall()
    return [{**dict(r._mapping), "at": r.at.isoformat() + "Z" if r.at else None} for r in rows]

# ─────────────────────────────────────────────
# Notifications (in the portal; email digests later use the same data)
# ─────────────────────────────────────────────
DUE_SOON_DAYS = 7

def _open_deliverables(db, pairs, today) -> list:
    """Unsubmitted deliverables of the given (pap_id, office) pairs that are overdue or
    due within DUE_SOON_DAYS. The due date is the approved extension if there is one."""
    if not pairs:
        return []
    pap_ids = list({p for p, _ in pairs})
    acts = db.execute(text("""
        SELECT pm.id, pm.pap_id, pm.output_deliverable, pm.deadline, p.name AS pap_name, p.offices
        FROM pap_monitoring pm JOIN paps p ON p.id = pm.pap_id
        WHERE pm.pap_id IN :ids AND pm.deadline IS NOT NULL
    """).bindparams(bindparam("ids", expanding=True)), {"ids": pap_ids}).fetchall()
    if not acts:
        return []
    subs = {
        (r.pap_monitoring_id, r.office): r
        for r in db.execute(text("""
            SELECT pap_monitoring_id, office, actual_submission, extension_date, due_end FROM pap_submissions
            WHERE pap_monitoring_id IN :ids
        """).bindparams(bindparam("ids", expanding=True)), {"ids": [a.id for a in acts]}).fetchall()
    }
    wanted = set(pairs)
    out = []
    for a in acts:
        covered = _pap_coverage(a.offices)
        for office in [o for p, o in wanted if p == a.pap_id and o in covered]:
            sub = subs.get((a.id, office))
            if sub and sub.actual_submission:
                continue
            if sub and sub.extension_date:
                due = _to_date(sub.extension_date)
            elif sub and sub.due_end:
                due = _to_date(sub.due_end)
            else:
                due = _to_date(a.deadline)
            days = (due - today).days
            if days < 0 or days <= DUE_SOON_DAYS:
                out.append({
                    "activity_id": a.id, "pap_id": a.pap_id, "pap_name": a.pap_name, "office": office,
                    "output_deliverable": a.output_deliverable, "due": due.isoformat(),
                    "extended": bool(sub and sub.extension_date),
                    "state": "overdue" if days < 0 else "due_soon", "days": days,
                })
    out.sort(key=lambda x: (x["days"], x["pap_name"] or "", x["output_deliverable"] or ""))
    return out

@app.get("/api/notifications")
def get_notifications(user=Depends(verify_session), db: Session = Depends(get_db)):
    """What needs action for the signed-in person:
    - mine: deliverables of the PAPs they handle (focal or alternate) for their province,
      overdue or due within a week and not yet submitted;
    - office (heads of PSO offices): the same for every PAP of their province, with counts per PAP."""
    today = _manila_today()
    year = today.year
    mine = []
    rows = db.execute(text("""
        SELECT fp.pap_id, fp.office FROM pap_focal_persons fp JOIN paps p ON p.id = fp.pap_id
        WHERE p.year = :y AND fp.office <> :regional AND (fp.focal_id = :me OR fp.alternate_id = :me)
    """), {"y": year, "regional": REGIONAL_FOCAL, "me": user.id}).fetchall()
    if rows:
        mine = _open_deliverables(db, [(r.pap_id, r.office) for r in rows], today)
    office = None
    if _is_office_head(user) and user.office in PSO_OFFICES:
        paps = db.execute(text("SELECT id FROM paps WHERE year = :y"), {"y": year}).fetchall()
        items = _open_deliverables(db, [(p.id, o) for p in paps for o in _user_offices(user)], today)
        by_pap = {}
        for it in items:
            e = by_pap.setdefault(it["pap_id"], {"pap_id": it["pap_id"], "pap_name": it["pap_name"], "overdue": 0, "due_soon": 0})
            e[it["state"]] += 1
        office = {
            "office": user.office,
            "overdue": sum(1 for i in items if i["state"] == "overdue"),
            "due_soon": sum(1 for i in items if i["state"] == "due_soon"),
            "by_pap": sorted(by_pap.values(), key=lambda e: (-e["overdue"], -e["due_soon"], (e["pap_name"] or "").lower())),
            "items": items,
        }
    count = len({(i["activity_id"], i["office"]) for i in mine} | (
        {(i["activity_id"], i["office"]) for i in office["items"]} if office else set()))
    return {"today": today.isoformat(), "due_soon_days": DUE_SOON_DAYS, "mine": mine, "office": office, "count": count}

# ─────────────────────────────────────────────
# My Profile (the signed-in account only)
# ─────────────────────────────────────────────
def _assignment_progress(db, pairs, today) -> dict:
    """(pap_id, office) → deliverable progress for that assignment: total, submitted, overdue
    and the next due date. A regional assignment counts every province and domain the PAP
    covers. Due dates follow _open_deliverables: an approved extension, then the province's
    own due date, then the regional one."""
    if not pairs:
        return {}
    pap_ids = list({p for p, _ in pairs})
    acts = db.execute(text("""
        SELECT pm.id, pm.pap_id, pm.deadline, p.offices
        FROM pap_monitoring pm JOIN paps p ON p.id = pm.pap_id
        WHERE pm.pap_id IN :ids AND pm.deadline IS NOT NULL
    """).bindparams(bindparam("ids", expanding=True)), {"ids": pap_ids}).fetchall()
    subs = {}
    if acts:
        subs = {
            (r.pap_monitoring_id, r.office): r
            for r in db.execute(text("""
                SELECT pap_monitoring_id, office, actual_submission, extension_date, due_end FROM pap_submissions
                WHERE pap_monitoring_id IN :ids
            """).bindparams(bindparam("ids", expanding=True)), {"ids": [a.id for a in acts]}).fetchall()
        }
    out = {}
    for pap_id, office in pairs:
        prog = {"total": 0, "submitted": 0, "overdue": 0, "next_due": None}
        for a in (x for x in acts if x.pap_id == pap_id):
            covered = _pap_coverage(a.offices)
            offices = covered if office == REGIONAL_FOCAL else [o for o in [office] if o in covered]
            for o in offices:
                sub = subs.get((a.id, o))
                prog["total"] += 1
                if sub and sub.actual_submission:
                    prog["submitted"] += 1
                    continue
                if sub and sub.extension_date:
                    due = _to_date(sub.extension_date)
                elif sub and sub.due_end:
                    due = _to_date(sub.due_end)
                else:
                    due = _to_date(a.deadline)
                if due < today:
                    prog["overdue"] += 1
                elif prog["next_due"] is None or due < prog["next_due"]:
                    prog["next_due"] = due
        if prog["next_due"]:
            prog["next_due"] = prog["next_due"].isoformat()
        out[(pap_id, office)] = prog
    return out

def _person_profile(db, user, year: Optional[int], private: bool) -> dict:
    """One person's profile: their directory record and the PAPs they are focal person or
    alternate for, one year at a time. Shared by My Profile and Personnel Profiles, so both
    show the same figures. Assignments are read from that year's own PAP rows (copying a
    year creates new PAPs and focal rows), so past years keep their own focal persons.
    private: the person is the viewer, so sign-in details are included."""
    today = _manila_today()
    account = public_person(user)
    account.pop("sessions_valid_after", None)
    account["status"] = effective_status(account.get("status"), statuses_from_leaves(db, today).get(user.id))
    account["is_office_head"] = _is_office_head(user)
    if private:
        account["has_password"] = bool(user.password_hash)
    # None = no portal account yet; "active" or "deactivated" (User Accounts).
    account["account_status"] = getattr(user, "account_status", "active")
    account["personnel_status"] = getattr(user, "personnel_status", "active")

    # Years this account has assignments in, so the year filter only offers useful years.
    my_years = sorted({int(r[0]) for r in db.execute(text("""
        SELECT DISTINCT p.year FROM pap_focal_persons fp JOIN paps p ON p.id = fp.pap_id
        WHERE p.year IS NOT NULL AND (fp.focal_id = :me OR fp.alternate_id = :me)
    """), {"me": user.id}).fetchall()}, reverse=True)
    info = _pap_years(db)
    current = info["current_year"]
    if year is not None:
        chosen = _clean_year(year)
    elif current in my_years or not my_years:
        chosen = info["default_year"] if not my_years else current
    else:
        earlier = [y for y in my_years if y < current]
        chosen = earlier[0] if earlier else my_years[-1]

    rows = db.execute(text("""
        SELECT fp.pap_id, fp.office, fp.focal_id, fp.alternate_id,
               p.name AS pap_name, p.service, p.year,
               f.name AS focal_name, a.name AS alternate_name
        FROM pap_focal_persons fp
        JOIN paps p ON p.id = fp.pap_id
        LEFT JOIN personnel f ON f.id = fp.focal_id
        LEFT JOIN personnel a ON a.id = fp.alternate_id
        WHERE p.year = :y AND (fp.focal_id = :me OR fp.alternate_id = :me)
    """), {"y": chosen, "me": user.id}).fetchall()
    progress = _assignment_progress(db, [(r.pap_id, r.office) for r in rows], today)

    # One entry per PAP; a person can hold it for more than one office (e.g. a province
    # and its domain). The PAP counts as primary if they are the focal person anywhere.
    office_order = {o: i for i, o in enumerate([REGIONAL_FOCAL, *DOMAIN_OFFICES])}
    by_pap = {}
    for r in rows:
        primary = r.focal_id == user.id
        pap = by_pap.setdefault(r.pap_id, {
            "pap_id": r.pap_id, "pap_name": r.pap_name, "service": r.service, "year": r.year,
            "designation": "alternate", "offices": [],
        })
        if primary:
            pap["designation"] = "primary"
        prog = progress.get((r.pap_id, r.office), {})
        pap["offices"].append({
            "office": r.office,
            "designation": "primary" if primary else "alternate",
            # The other person of the pair, so they know who to coordinate with.
            "partner_name": r.alternate_name if primary else r.focal_name,
            **prog,
        })
    assignments = list(by_pap.values())
    for pap in assignments:
        pap["offices"].sort(key=lambda o: office_order.get(o["office"], 99))
        pap["total"] = sum(o.get("total", 0) for o in pap["offices"])
        pap["submitted"] = sum(o.get("submitted", 0) for o in pap["offices"])
        pap["overdue"] = sum(o.get("overdue", 0) for o in pap["offices"])
        dues = [o["next_due"] for o in pap["offices"] if o.get("next_due")]
        pap["next_due"] = min(dues) if dues else None
    service_order = {s: i for i, s in enumerate(PAP_SERVICES)}
    assignments.sort(key=lambda p: (0 if p["designation"] == "primary" else 1,
                                    service_order.get(p["service"], 99), (p["pap_name"] or "").lower()))

    return {
        "account": account,
        "year": chosen,
        "current_year": current,
        "years": sorted(set(my_years) | {chosen, current}, reverse=True),
        "summary": {
            "total": len(assignments),
            "primary": sum(1 for p in assignments if p["designation"] == "primary"),
            "alternate": sum(1 for p in assignments if p["designation"] == "alternate"),
            "services": len({p["service"] for p in assignments if p["service"]}),
        },
        "assignments": assignments,
    }

@app.get("/api/me/profile")
def get_my_profile(year: Optional[int] = None, user=Depends(verify_session), db: Session = Depends(get_db)):
    """The signed-in account's own profile.
    Takes no person id: the account always comes from the session, so nobody can read
    another account's profile by changing the address. Read-only; grants nothing."""
    return _person_profile(db, user, year, private=True)

def _people_scope(user):
    """Which personnel a viewer may open in Personnel Profiles, as (SQL condition, params).
    SuperAdmin and RSSO: everyone. PSO (heads included): their own province's staff.
    Any other account: only themselves. Narrower than /api/personnel, never wider."""
    if user.portal_role in ("SuperAdmin", "RSSO"):
        return "1 = 1", {}
    if user.portal_role == "PSO" and user.office in PSO_OFFICES:
        return "(office = :scope_office OR id = :scope_me)", {"scope_office": user.office, "scope_me": user.id}
    return "id = :scope_me", {"scope_me": user.id}

PEOPLE_FIELDS = ("id, name, role, unit, office, portal_role, email, photo_url, status, local_ext, "
                 "account_status, personnel_status")

@app.get("/api/people")
def list_people(user=Depends(verify_session), db: Session = Depends(get_db)):
    """Personnel the viewer may open in Personnel Profiles (see _people_scope), with today's
    status. Search, filters and paging happen in the browser over this one list."""
    where, params = _people_scope(user)
    rows = db.execute(text(f"SELECT {PEOPLE_FIELDS} FROM personnel WHERE {where} ORDER BY name"), params).fetchall()
    on_leave = statuses_from_leaves(db, _manila_today())
    people = []
    for r in rows:
        d = dict(r._mapping)
        d["status"] = effective_status(d.get("status"), on_leave.get(d["id"]))
        people.append(d)
    return people

@app.get("/api/people/{person_id}/profile")
def get_person_profile(person_id: str, year: Optional[int] = None,
                       user=Depends(verify_session), db: Session = Depends(get_db)):
    """One person's profile for a year, if the viewer may open it (see _people_scope).
    Someone outside the viewer's scope gets 404, the same as an unknown id, so the
    address can't be used to find out who exists. Read-only; grants nothing."""
    where, params = _people_scope(user)
    person = db.execute(text(f"SELECT * FROM personnel WHERE id = :pid AND {where}"),
                        {**params, "pid": person_id}).fetchone()
    if not person:
        raise HTTPException(status_code=404, detail="Person not found.")
    return _person_profile(db, person, year, private=person.id == user.id)

def _pap_periods(db, pap_id: str) -> list:
    """The periods a PAP's activities fall in, in calendar order."""
    rows = db.execute(text("SELECT DISTINCT activity_type, quarter, month FROM pap_monitoring WHERE pap_id = :p"),
                      {"p": pap_id}).fetchall()
    order = {p: i for i, p in enumerate(PERIOD_ORDER)}
    return sorted({_period_of(r.activity_type, r.quarter, r.month) for r in rows}, key=lambda p: order.get(p, 99))

# Counts a province may enter per period beside the workload, chosen per PAP. "max" names
# what a count can't exceed (another count, or the workload).
COUNT_COLUMNS = [
    {"id": "received_cutoff", "label": "Received by cut-off", "max": ["received", "workload"]},
    {"id": "received", "label": "Received", "max": ["workload"]},
    {"id": "good", "label": "Good", "max": ["received", "workload"]},
]
COUNT_IDS = [c["id"] for c in COUNT_COLUMNS]
COUNT_LABELS = {c["id"]: c["label"] for c in COUNT_COLUMNS}

def _json_list(value) -> list:
    try:
        v = json.loads(value) if value else []
        return v if isinstance(v, list) else []
    except (ValueError, TypeError):
        return []

def _json_counts(value) -> dict:
    try:
        v = json.loads(value) if value else {}
    except (ValueError, TypeError):
        return {}
    return {k: n for k, n in v.items() if k in COUNT_IDS and isinstance(n, int)} if isinstance(v, dict) else {}

def _workload_settings(pap) -> dict:
    cols = _json_list(getattr(pap, "count_columns", None))
    return {
        "enabled": bool(pap.workload_enabled),
        "uniform": bool(pap.workload_uniform),
        "sample_label": pap.sample_label or "samples",
        "count_columns": [c for c in COUNT_IDS if c in cols],
    }

@app.get("/api/workload-settings/{year}")
def get_workload_settings(year: int, user=Depends(verify_session), db: Session = Depends(get_db)):
    year = _clean_year(year)
    paps = db.execute(text(
        "SELECT id, name, workload_enabled, workload_uniform, sample_label, count_columns FROM paps WHERE year = :y ORDER BY name"
    ), {"y": year}).fetchall()
    return {
        "year": year,
        "locked": _year_locked(db, year),
        "paps": [{"pap_id": p.id, "pap_name": p.name, **_workload_settings(p)} for p in paps],
        "count_columns": [{"id": c["id"], "label": c["label"]} for c in COUNT_COLUMNS],
    }

@app.put("/api/workload-settings/{year}")
def save_workload_settings(year: int, body: WorkloadSettingsUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    year = _clean_year(year)
    _refuse_if_locked(db, year)
    ids = {r.id for r in db.execute(text("SELECT id FROM paps WHERE year = :y"), {"y": year}).fetchall()}
    try:
        for p in body.paps:
            if p.pap_id not in ids:
                raise HTTPException(status_code=400, detail="Some PAPs are no longer in this year. Reload the page and try again.")
            label = " ".join((p.sample_label or "").split()) or None
            db.execute(text(
                "UPDATE paps SET workload_enabled = :e, workload_uniform = :u, sample_label = :l WHERE id = :id"
            ), {"e": p.enabled, "u": p.uniform, "l": label, "id": p.pap_id})
            if p.count_columns is not None:
                if any(c not in COUNT_IDS for c in p.count_columns):
                    raise HTTPException(status_code=400, detail="Unknown count column. Reload the page and try again.")
                cols = [c for c in COUNT_IDS if c in p.count_columns]
                db.execute(text("UPDATE paps SET count_columns = :c WHERE id = :id"),
                           {"c": json.dumps(cols) if cols else None, "id": p.pap_id})
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the workload settings", e)
    audit(db, "workload_settings.saved", actor=user, target=str(year), request=request)
    return get_workload_settings(year, user, db)

@app.get("/api/paps/{pap_id}/workload")
def get_pap_workload(pap_id: str, user=Depends(verify_session), db: Session = Depends(get_db)):
    pap = db.execute(text(
        "SELECT id, year, workload_enabled, workload_uniform, sample_label, count_columns FROM paps WHERE id = :id"
    ), {"id": pap_id}).fetchone()
    if not pap:
        raise HTTPException(status_code=404, detail="PAP not found")
    rows = db.execute(text(
        "SELECT office, period, workload, responded, counts FROM pap_workload WHERE pap_id = :p"
    ), {"p": pap_id}).fetchall()
    return {
        "pap_id": pap_id,
        "settings": _workload_settings(pap),
        "periods": _pap_periods(db, pap_id),
        "rows": [{"office": r.office, "period": r.period, "workload": r.workload, "responded": r.responded,
                  "counts": _json_counts(r.counts)} for r in rows],
        "count_columns": [{"id": c["id"], "label": c["label"]} for c in COUNT_COLUMNS],
    }

@app.put("/api/paps/{pap_id}/workload/{office}")
def save_pap_workload(pap_id: str, office: str, body: WorkloadUpdate, request: Request, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Save one province's workload and samples responded for a PAP. Rows left out stay
    as they are; a row with both values empty is cleared."""
    if office not in DOMAIN_OFFICES:
        raise HTTPException(status_code=400, detail=f"Unknown province: {office}")
    pap = db.execute(text(
        "SELECT id, year, workload_enabled, workload_uniform, offices, count_columns FROM paps WHERE id = :id"
    ), {"id": pap_id}).fetchone()
    if not pap:
        raise HTTPException(status_code=404, detail="PAP not found")
    if office not in _pap_coverage(pap.offices):
        raise HTTPException(status_code=400, detail=f"This PAP doesn't cover {office}.")
    if user.portal_role == "PSO" and _province_of(office) != user.office:
        raise HTTPException(status_code=403, detail="PSO accounts can only enter workload for their own province.")
    _refuse_if_locked(db, pap.year)
    info = _rating_settings(db, pap.year)
    if not _may_edit(user, info["settings"], "workload"):
        raise HTTPException(status_code=403, detail="Your account can't change the workload for this year (see Rating Settings → Who edits what).")
    if not pap.workload_enabled:
        raise HTTPException(status_code=400, detail="Workload is off for this PAP. RSSO can turn it on in Rating Settings.")

    periods = set(_pap_periods(db, pap_id))
    allowed = periods | ({"all"} if pap.workload_uniform else set())
    for r in body.rows:
        if r.period not in allowed:
            raise HTTPException(status_code=400, detail=f"Unknown period for this PAP: {r.period}")
    # Check responded against the workload that applies to each period.
    existing = {
        row.period: row
        for row in db.execute(text(
            "SELECT period, workload, responded, counts FROM pap_workload WHERE pap_id = :p AND office = :o"
        ), {"p": pap_id, "o": office}).fetchall()
    }
    sent = {r.period: r for r in body.rows}
    def workload_of(period):
        key = "all" if pap.workload_uniform else period
        if key in sent:
            return sent[key].workload
        return existing[key].workload if key in existing else None
    for r in body.rows:
        if r.period == "all" or r.responded is None:
            continue
        w = workload_of(r.period)
        if w is not None and r.responded > w:
            label = "the one-time round" if r.period == "one-time" else r.period
            raise HTTPException(status_code=400, detail=f"{label}: samples responded ({r.responded}) can't be more than the workload ({w}).")
    # Counts: only the PAP's count columns, only for real periods, each within its limits.
    used_cols = set(_json_list(pap.count_columns))
    new_counts = {}
    for r in body.rows:
        if r.counts is None:
            continue
        label = "the one-time round" if r.period == "one-time" else r.period
        if r.period == "all":
            if any(v is not None for v in r.counts.values()):
                raise HTTPException(status_code=400, detail="Counts are entered per period, not for every period at once.")
            continue
        for k, v in r.counts.items():
            if k not in COUNT_IDS or (k not in used_cols and v is not None):
                raise HTTPException(status_code=400, detail=f"{label}: this PAP doesn't use the count \"{COUNT_LABELS.get(k, k)}\".")
            if v is not None and (v < 0 or v > 10_000_000):
                raise HTTPException(status_code=400, detail=f"{label}: counts are whole numbers of 0 or more.")
        old = _json_counts(existing[r.period].counts) if r.period in existing else {}
        merged = {**old, **{k: v for k, v in r.counts.items() if v is not None}}
        for k, v in r.counts.items():
            if v is None:
                merged.pop(k, None)
        values = {**merged, "workload": workload_of(r.period)}
        for col in COUNT_COLUMNS:
            v = merged.get(col["id"])
            for cap in col["max"] if v is not None else []:
                limit = values.get(cap)
                if limit is not None and v > limit:
                    cap_name = "the workload" if cap == "workload" else COUNT_LABELS[cap].lower()
                    raise HTTPException(status_code=400, detail=f"{label}: {col['label'].lower()} ({v}) can't be more than {cap_name} ({limit}).")
        new_counts[r.period] = merged
    try:
        for r in body.rows:
            old = existing.get(r.period)
            label = "Same every period" if r.period == "all" else ("One-time" if r.period == "one-time" else r.period)
            old_counts = _json_counts(old.counts) if old else {}
            changes = [
                ("workload", old.workload if old else None, r.workload),
                ("responded", old.responded if old else None, r.responded),
            ]
            if r.period in new_counts:
                changes += [(COUNT_LABELS[c], old_counts.get(c), new_counts[r.period].get(c)) for c in COUNT_IDS]
            _log_changes(db, user, pap_id, office, changes, subject=f"Workload · {label}")
        for r in body.rows:
            old = existing.get(r.period)
            counts = new_counts[r.period] if r.period in new_counts else (_json_counts(old.counts) if old else {})
            params = {"p": pap_id, "o": office, "period": r.period, "w": r.workload, "r": r.responded, "by": user.id,
                      "c": json.dumps(counts) if counts else None}
            if r.workload is None and r.responded is None and not counts:
                db.execute(text("DELETE FROM pap_workload WHERE pap_id = :p AND office = :o AND period = :period"), params)
            elif r.period in existing:
                db.execute(text("UPDATE pap_workload SET workload = :w, responded = :r, counts = :c, updated_by = :by "
                                "WHERE pap_id = :p AND office = :o AND period = :period"), params)
            else:
                db.execute(text("INSERT INTO pap_workload (pap_id, office, period, workload, responded, counts, updated_by) "
                                "VALUES (:p, :o, :period, :w, :r, :c, :by)"), params)
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the workload", e)
    audit(db, "workload.saved", actor=user, target=f"{pap_id} {office}", request=request)
    return get_pap_workload(pap_id, user, db)

# ─────────────────────────────────────────────
# Field Awards calculation (Household). Everything rated comes from here: points per
# deliverable and province, round scores, PAP scores and the province's Household
# rating. Rules and their order are written out in the design doc.
# ─────────────────────────────────────────────
QUARTER_END_MONTH = {"Q1": 3, "Q2": 6, "Q3": 9, "Q4": 12}

def _iso(d):
    return d.isoformat() if d else None

def _days_late(due: date, actual: date, general: dict):
    """Days from the due date to the actual date (0 if on or before it). Working days skip
    weekends and the year's holidays. Returns (days, days_skipped)."""
    if actual <= due:
        return 0, 0
    if general.get("day_count") != "working":
        return (actual - due).days, 0
    holidays = {h["date"] if isinstance(h["date"], str) else h["date"].isoformat() for h in general.get("holidays", [])}
    days = skipped = 0
    d = due + timedelta(days=1)
    while d <= actual:
        if d.weekday() >= 5 or d.isoformat() in holidays:
            skipped += 1
        else:
            days += 1
        d += timedelta(days=1)
    return days, skipped

def _scale_points(scale: dict, days: int):
    for i, b in enumerate(scale["bands"]):
        if days <= b["max_days_late"]:
            low = scale["bands"][i - 1]["max_days_late"] + 1 if i else 0
            label = "on time" if b["max_days_late"] == 0 else (
                f"{low}–{b['max_days_late']} days late" if low != b["max_days_late"] else f"{low} day{'s' if low != 1 else ''} late")
            return float(b["points"]), label
    last = scale["bands"][-1]["max_days_late"] if scale["bands"] else 0
    return float(scale["later_points"]), f"more than {last} days late"

def _error_points(h: dict, pct: float):
    bands = h["error_bands"]
    for i, b in enumerate(bands):
        if pct <= b["max_pct"]:
            label = "no errors" if b["max_pct"] == 0 else f"up to {b['max_pct']:g}%"
            return float(b["points"]), label
    return float(h["above_points"]), f"above {bands[-1]['max_pct']:g}%" if bands else "any errors"

def _fa_data(db, year: int, pap_ids=None):
    """Loads what the calculation needs for a year (or some of its PAPs)."""
    where = "p.year = :y" + (" AND p.id IN :ids" if pap_ids else "")
    params = {"y": year}
    if pap_ids:
        params["ids"] = tuple(pap_ids)
    stmt = text(f"""
        SELECT pm.id, pm.pap_id, pm.activity_type, pm.quarter, pm.month, pm.output_deliverable, pm.deadline,
               pm.rate_field_awards, pm.fa_category, pm.fa_output, pm.monitoring_only
        FROM pap_monitoring pm JOIN paps p ON p.id = pm.pap_id WHERE {where}
    """)
    if pap_ids:
        stmt = stmt.bindparams(bindparam("ids", expanding=True))
        params["ids"] = list(pap_ids)
    acts = db.execute(stmt, params).fetchall()
    act_ids = [a.id for a in acts]
    subs = {}
    if act_ids:
        rows = db.execute(text("""
            SELECT pap_monitoring_id, office, actual_submission, nr_topics, df_error_pct, df_error_count, extension_date,
                   due_end, est_quantity, est_standards
            FROM pap_submissions WHERE pap_monitoring_id IN :ids
        """).bindparams(bindparam("ids", expanding=True)), {"ids": act_ids}).fetchall()
        subs = {(r.pap_monitoring_id, r.office): r for r in rows}
    pstmt = text(f"SELECT p.id, p.name, p.fa_weight, p.workload_enabled, p.workload_uniform, p.offices, "
                 f"p.est_included, p.est_weight FROM paps p WHERE {where}")
    if pap_ids:
        pstmt = pstmt.bindparams(bindparam("ids", expanding=True))
    paps = {r.id: r for r in db.execute(pstmt, params).fetchall()}
    wl = {}
    counts = {}
    if paps:
        for r in db.execute(text("SELECT pap_id, office, period, workload, counts FROM pap_workload WHERE pap_id IN :ids")
                            .bindparams(bindparam("ids", expanding=True)), {"ids": list(paps)}).fetchall():
            wl[(r.pap_id, r.office, r.period)] = r.workload
            c = _json_counts(r.counts)
            if c:
                counts[(r.pap_id, r.office, r.period)] = c
    wl["_counts"] = counts
    return acts, subs, paps, wl

def _score_activity(act, sub, settings, workload_total, today):
    """Timeliness and quality points for one Household NR/DF deliverable in one province."""
    g, h = settings["general"], settings["household"]
    kind = act.fa_output
    scale = h["nr_timeliness"] if kind == "NR" else h["df_timeliness"]
    # The province's own due end date, if RSSO set one, else the deliverable's.
    deadline = _to_date(sub.due_end) if sub and getattr(sub, "due_end", None) else _to_date(act.deadline)
    ext = _to_date(sub.extension_date) if sub and sub.extension_date else None
    due = ext or deadline
    actual = _to_date(sub.actual_submission) if sub and sub.actual_submission else None

    # Household deliverables have set deadlines: days late are calendar days. (Working days
    # and holidays are for deadlines worked out from a date of conduct, e.g. CBMS.)
    t = {"due": _iso(deadline), "extension": _iso(ext), "actual": _iso(actual), "day_count": "calendar"}
    if actual:
        days, skipped = _days_late(due, actual, {"day_count": "calendar"})
        pts, band = _scale_points(scale, days)
        cap = g.get("extension_cap")
        if ext and cap is not None and deadline and actual > deadline and pts > cap:
            pts, band = float(cap), f"{band}, capped at {cap:g} for an extension"
        t.update(status="rated", points=pts, days_late=days, days_skipped=skipped, band=band)
    elif due and today > due:
        t.update(status="not_submitted", points=float(scale["not_submitted_points"]), band="not submitted")
    else:
        t.update(status="pending", points=None, band="not due yet")

    q = {"kind": "topics" if kind == "NR" else "errors"}
    if t["status"] == "not_submitted":
        q.update(status="not_submitted", points=0.0, band="not submitted")
    elif t["status"] == "pending":
        q.update(status="pending", points=None, band="not submitted yet")
    elif kind == "NR":
        names = h["nr_topics"]
        covered = None
        if sub and sub.nr_topics is not None:
            try:
                covered = [i for i in json.loads(sub.nr_topics) if isinstance(i, int) and 0 <= i < len(names)]
            except (ValueError, TypeError):
                covered = None
        q.update(topics_total=len(names), topics=names)
        # A submitted report covers every topic unless RSSO unticks some.
        default = covered is None
        if default:
            covered = list(range(len(names)))
        n = len(covered)
        tp = h["topic_points"]
        q.update(status="rated", points=float(tp[n] if n < len(tp) else tp[-1]), covered=covered, default=default,
                 band=f"{n} of {len(names)} topics" + (" (all, by default)" if default else ""))
    else:
        entry = h.get("error_entry", "percent")
        pct = None
        q.update(entry=entry)
        if entry == "count":
            count = sub.df_error_count if sub else None
            q.update(error_count=count, workload=workload_total)
            if count is not None and workload_total:
                pct = count / workload_total * 100
            elif count is not None:
                q.update(status="pending", points=None, band="workload needed to work out the rate")
        else:
            pct = float(sub.df_error_pct) if sub and sub.df_error_pct is not None else None
        if pct is not None:
            pts, band = _error_points(h, pct)
            q.update(status="rated", points=pts, error_pct=round(pct, 4), band=band)
        elif "status" not in q:
            q.update(status="pending", points=None, band="error rate not entered yet")
    return {"timeliness": t, "quality": q}

def _days_text(days: int) -> str:
    if days < 0:
        return f"{-days} day{'s' if days != -1 else ''} early"
    if days == 0:
        return "on the due date"
    return f"{days} day{'s' if days != 1 else ''} late"

def _score_crops(act, sub, crops: dict, today, family: str = "crops"):
    """Rubric points for one Establishment deliverable in one province or domain:
    Timeliness (signed calendar days from the due date) + Quantity + Quality. Used by the
    crops rubric and, per output, by the multi-output families (LPS:E, LaPAD)."""
    deadline = _to_date(sub.due_end) if sub and getattr(sub, "due_end", None) else _to_date(act.deadline)
    ext = _to_date(sub.extension_date) if sub and sub.extension_date else None
    due = ext or deadline
    actual = _to_date(sub.actual_submission) if sub and sub.actual_submission else None
    ts = crops["timeliness"]
    t_max = max([b["points"] for b in ts["bands"]] + [ts["later_points"]])
    qn = crops["quantity_points"]
    qn_max = max(qn.values())
    sp = crops["standard_points"]
    ql_max = max(sp)
    names = crops["standards"]

    t = {"due": _iso(deadline), "extension": _iso(ext), "actual": _iso(actual), "day_count": "calendar", "max": t_max}
    if actual and due:
        days = (actual - due).days
        pts = next((float(b["points"]) for b in ts["bands"] if days <= b["max_days"]), float(ts["later_points"]))
        t.update(status="rated", points=pts, days=days, days_late=max(days, 0), band=_days_text(days))
    elif actual:
        t.update(status="pending", points=None, band="no due date set")
    elif due and today > due:
        t.update(status="not_submitted", points=float(ts["not_submitted_points"]), band="not submitted")
    else:
        t.update(status="pending", points=None, band="not due yet")

    quantity = {"max": qn_max}
    standards = {"max": ql_max, "names": names, "total": len(names)}
    if t["status"] == "rated":
        choice = (sub.est_quantity if sub else None) or "all"
        quantity.update(status="rated", choice=choice, default=not (sub and sub.est_quantity),
                        points=float(qn.get(choice, 0)), band=EST_QUANTITY_TEXT.get(choice, choice))
        met = None
        if sub and sub.est_standards is not None:
            try:
                met = [i for i in json.loads(sub.est_standards) if isinstance(i, int) and 0 <= i < len(names)]
            except (ValueError, TypeError):
                met = None
        default = met is None
        if default:
            met = list(range(len(names)))
        n = len(met)
        standards.update(status="rated", met=met, default=default, points=float(sp[n] if n < len(sp) else sp[-1]),
                         band=f"{n} of {len(names)} standards met" + (" (all, by default)" if default else ""))
    elif t["status"] == "not_submitted":
        quantity.update(status="not_submitted", points=0.0, band="not submitted")
        standards.update(status="not_submitted", points=0.0, band="not submitted")
    else:
        quantity.update(status="pending", points=None, band=t["band"])
        standards.update(status="pending", points=None, band=t["band"])

    q_pts = None if quantity["points"] is None or standards["points"] is None else quantity["points"] + standards["points"]
    q = {"kind": "crops", "status": t["status"] if t["status"] != "rated" else "rated", "points": q_pts,
         "max": qn_max + ql_max, "band": f"{quantity['band']}; {standards['band']}" if t["status"] == "rated" else t["band"],
         "quantity": quantity, "standards": standards}
    full = t_max + qn_max + ql_max
    total = None if t["points"] is None or q_pts is None else t["points"] + q_pts
    score = None if total is None or not full else total / full * 100
    out = {"family": "crops" if family == "crops" else "multi", "timeliness": t, "quality": q,
           "total": total, "max_total": full, "score": score}
    if family in EST_MULTI:
        out.update(group=family, output=act.fa_output.split(":", 1)[1], output_name=EST_OUTPUT_NAMES.get(act.fa_output))
    return out

def _score_monthly(act, sub, pap, wl: dict, office: str, conf: dict, today):
    """MISSI / PPS questionnaires for one month in one province or domain, from the counts
    beside the workload: Timeliness = received by the cut-off ÷ workload × T points,
    Quantity = received ÷ workload × QN points, Quality = good ÷ workload × QL points."""
    period = _period_of(act.activity_type, act.quarter, act.month)
    deadline = _to_date(sub.due_end) if sub and getattr(sub, "due_end", None) else _to_date(act.deadline)
    tp, qnp, qlp = float(conf["t_points"]), float(conf["qn_points"]), float(conf["ql_points"])
    w = None
    if pap is not None and pap.workload_enabled:
        w = wl.get((act.pap_id, office, "all" if pap.workload_uniform else period))
    c = wl.get("_counts", {}).get((act.pap_id, office, period), {})
    cut, rec, good = c.get("received_cutoff"), c.get("received"), c.get("good")
    counts = {"workload": w, "received_cutoff": cut, "received": rec, "good": good}
    t = {"due": _iso(deadline), "extension": None, "actual": None, "day_count": "calendar", "max": tp}
    q = {"kind": "monthly", "max": qnp + qlp}
    out = {"family": "monthly", "counts": counts, "max_total": tp + qnp + qlp, "total": None, "score": None,
           "workload_on": bool(pap is not None and pap.workload_enabled)}
    if w == 0:
        band = "no workload this period (left out)"
        t.update(status="pending", points=None, band=band)
        q.update(status="pending", points=None, band=band)
        return {**out, "timeliness": t, "quality": q, "no_workload": True}
    if w is None or None in (cut, rec, good):
        due_passed = bool(deadline and today > deadline)
        missing = "workload" if w is None else "counts"
        band = f"{missing} not entered yet" if due_passed else "not due yet"
        t.update(status="pending", points=None, band=band)
        q.update(status="pending", points=None, band=band)
        return {**out, "timeliness": t, "quality": q, "overdue": due_passed}
    t_pts, qn_pts, ql_pts = cut / w * tp, rec / w * qnp, good / w * qlp
    t.update(status="rated", points=t_pts, band=f"{cut} of {w} received by the cut-off")
    q.update(status="rated", points=qn_pts + ql_pts, band=f"{rec} received, {good} good, of {w}",
             quantity={"status": "rated", "points": qn_pts, "max": qnp, "band": f"{rec} of {w} received"},
             quality={"status": "rated", "points": ql_pts, "max": qlp, "band": f"{good} of {w} good"})
    total = t_pts + qn_pts + ql_pts
    full = tp + qnp + qlp
    return {**out, "timeliness": t, "quality": q, "total": total, "score": total / full * 100 if full else None,
            "parts": {"t": t_pts, "qn": qn_pts, "ql": ql_pts}}

def _in_review(period: str, due, g: dict, year: int, period_filter) -> bool:
    """Whether a period counts in the review (mid-year: months up to the cut-off month,
    quarters ending by then, one-time deliverables due by the end of that month)."""
    if period_filter != "midyear":
        return True
    end_month = int(g.get("midyear_end_month", 6))
    if period == "one-time":
        cutoff = date(year, end_month + 1, 1) - timedelta(days=1)
        return bool(due and due <= cutoff)
    if period in QUARTER_END_MONTH:
        return QUARTER_END_MONTH[period] <= end_month
    if period in PERIOD_ORDER[:12]:
        return PERIOD_ORDER.index(period) + 1 <= end_month
    return True

def _fa_compute(db, year: int, pap_ids=None, offices=None, period_filter=None):
    """The whole Household calculation for a year (optionally some PAPs, some provinces,
    and only mid-year periods). Returns activities, rounds, PAP scores and province ratings."""
    settings = _rating_settings(db, year)["settings"]
    h, g = settings["household"], settings["general"]
    w = h["weights"]
    today = _manila_today()
    acts, subs, paps, wl = _fa_data(db, year, pap_ids)
    offices = offices or list(PSO_OFFICES)

    # Establishment scores are also needed for the domains under the provinces asked for
    # (Davao City counts toward Davao del Sur).
    est_offices = list(dict.fromkeys(list(offices) + [d for d, p in DOMAIN_PARENT.items() if p in offices]))
    crops_conf = settings["establishment"]["crops"]
    multi_conf = settings["establishment"]["multi"]
    monthly_conf = settings["establishment"]["monthly"]

    activities = {}
    rounds = {}   # (pap_id, period) -> {"NR": act, "DF": act}
    est_acts = []  # Establishment deliverables with a scoring family
    for a in acts:
        if not a.rate_field_awards or a.monitoring_only:
            continue
        fam = _est_family(a.fa_output) if a.fa_category == "Establishment" else None
        if fam == "monthly":
            activities[a.id] = {o: _score_monthly(a, subs.get((a.id, o)), paps.get(a.pap_id), wl, o, monthly_conf, today)
                                for o in est_offices}
            est_acts.append(a)
            continue
        if fam:
            conf = crops_conf if fam == "crops" else multi_conf
            activities[a.id] = {o: _score_crops(a, subs.get((a.id, o)), conf, today, fam) for o in est_offices}
            est_acts.append(a)
            continue
        if a.fa_category == "Establishment":
            activities[a.id] = {o: {"status": "untagged", "category": "Establishment"} for o in est_offices}
            continue
        if a.fa_category != "Household":
            activities[a.id] = {o: {"status": "no_rules", "category": a.fa_category} for o in est_offices}
            continue
        if not a.fa_output:
            activities[a.id] = {o: {"status": "untagged"} for o in est_offices}
            continue
        period = _period_of(a.activity_type, a.quarter, a.month)
        rounds.setdefault((a.pap_id, period), {})[a.fa_output] = a
        pap = paps.get(a.pap_id)
        per_office = {}
        for o in est_offices:
            total = None
            if pap and pap.workload_enabled:
                total = wl.get((a.pap_id, o, "all" if pap.workload_uniform else period))
            per_office[o] = _score_activity(a, subs.get((a.id, o)), settings, total, today)
        activities[a.id] = per_office

    weight_keys = (("NR", "timeliness", "tnr"), ("NR", "quality", "qlnr"), ("DF", "timeliness", "tdf"), ("DF", "quality", "qldf"))
    # Household is scored for every province asked for and its domains (Davao City).
    round_out = {o: [] for o in est_offices}
    pap_scores = {o: {} for o in est_offices}
    order = {p: i for i, p in enumerate(PERIOD_ORDER)}
    for (pap_id, period), outs in sorted(rounds.items(), key=lambda kv: (kv[0][0], order.get(kv[0][1], 99))):
        if period_filter == "midyear":
            end_month = int(g.get("midyear_end_month", 6))
            if period == "one-time":
                due = min((_to_date(x.deadline) for x in outs.values()), default=None)
                cutoff = date(year, end_month + 1, 1) - timedelta(days=1)
                if not due or due > cutoff:
                    continue
            elif period in QUARTER_END_MONTH:
                if QUARTER_END_MONTH[period] > end_month:
                    continue
            elif period in PERIOD_ORDER[:12] and PERIOD_ORDER.index(period) + 1 > end_month:
                continue
        pap_row = paps.get(pap_id)
        covered = _pap_coverage(pap_row.offices if pap_row else None)
        for o in est_offices:
            if o not in covered:
                continue   # the PAP doesn't run in this province: left out, not counted as 0
            parts, pending = [], False
            for out, comp, key in weight_keys:
                act = outs.get(out)
                if act is None:
                    if h.get("missing_output", "strict") == "strict":
                        parts.append({"output": out, "component": comp, "weight": w[key], "points": 0.0, "missing": True})
                    continue
                r = activities[act.id][o][comp]
                pts = r["points"]
                if pts is None:
                    if g.get("unfinished_rounds") == "zero":
                        parts.append({"output": out, "component": comp, "weight": w[key], "points": 0.0, "unfinished": True})
                        continue
                    pending = True
                parts.append({"output": out, "component": comp, "weight": w[key], "points": pts})
            used = sum(p["weight"] for p in parts)
            score = None
            if not pending and used:
                score = sum(p["points"] * p["weight"] for p in parts) / (5 * used) * 100
            round_out[o].append({"pap_id": pap_id, "period": period, "parts": parts,
                                 "status": "pending" if pending else "rated", "score": score})
            if score is not None:
                pap_scores[o].setdefault(pap_id, []).append(score)

    # Establishment: each deliverable is its own round. A PAP's score in a province or
    # domain is the average of its scored rounds; Davao del Sur's is the simple average of
    # its own and Davao City's. The category rating is weighted by the Establishment PAP
    # weights (included PAPs only), over the PAPs the province runs.
    est_rounds = {o: [] for o in est_offices}
    # Multi-output families: a PAP's outputs of one period make one round.
    multi_groups = {}   # (pap_id, family, period) -> [act]
    for a in est_acts:
        fam = _est_family(a.fa_output)
        if fam in EST_MULTI:
            multi_groups.setdefault((a.pap_id, fam, _period_of(a.activity_type, a.quarter, a.month)), []).append(a)
    for (pap_id, fam, period), group in sorted(multi_groups.items(), key=lambda kv: (kv[0][0], kv[0][1], order.get(kv[0][2], 99))):
        due_any = min((_to_date(x.deadline) for x in group), default=None)
        if not _in_review(period, due_any, g, year, period_filter):
            continue
        weights = {x["code"]: float(x["weight"]) for x in multi_conf["outputs"].get(fam, [])}
        names = dict(EST_MULTI[fam]["outputs"])
        present = {x.fa_output.split(":", 1)[1] for x in group}
        missing = [names[c] for c, _ in EST_MULTI[fam]["outputs"] if c not in present and weights.get(c)]
        covered = _pap_coverage(paps[pap_id].offices if pap_id in paps else None)
        code_order = [c for c, _ in EST_MULTI[fam]["outputs"]]
        group = sorted(group, key=lambda x: code_order.index(x.fa_output.split(":", 1)[1]))
        for o in est_offices:
            if o not in covered:
                continue
            parts, pending = [], False
            for x in group:
                code = x.fa_output.split(":", 1)[1]
                r = activities[x.id][o]
                sc, unfinished = r["score"], False
                if sc is None:
                    if g.get("unfinished_rounds") == "zero":
                        sc, unfinished = 0.0, True
                    else:
                        pending = True
                parts.append({"activity_id": x.id, "output": code, "name": names[code],
                              "weight": weights.get(code, 0.0), "score": sc, "unfinished": unfinished})
            used = sum(p["weight"] for p in parts)
            score = None
            if not pending and used:
                score = sum(p["score"] * p["weight"] for p in parts) / used
            est_rounds[o].append({"pap_id": pap_id, "activity_id": group[0].id,
                                  "activity_ids": [x.id for x in group], "period": period, "family": "multi",
                                  "group": fam, "parts": parts, "weights_used": used, "missing": missing,
                                  "score": score, "unfinished": any(p["unfinished"] for p in parts),
                                  "status": "pending" if pending else "rated"})
    # MISSI / PPS: each tagged month is a round (months with no workload are left out).
    for a in sorted(est_acts, key=lambda x: order.get(_period_of(x.activity_type, x.quarter, x.month), 99)):
        if _est_family(a.fa_output) != "monthly":
            continue
        period = _period_of(a.activity_type, a.quarter, a.month)
        if not _in_review(period, _to_date(a.deadline), g, year, period_filter):
            continue
        covered = _pap_coverage(paps[a.pap_id].offices if a.pap_id in paps else None)
        for o in est_offices:
            if o not in covered:
                continue
            r = activities[a.id][o]
            if r.get("no_workload"):
                continue
            parts, unfinished = r.get("parts"), False
            if parts is None and r.get("overdue") and g.get("unfinished_rounds") == "zero":
                parts, unfinished = {"t": 0.0, "qn": 0.0, "ql": 0.0}, True
            est_rounds[o].append({"pap_id": a.pap_id, "activity_id": a.id, "period": period, "family": "monthly",
                                  "month_points": parts, "workload": r["counts"]["workload"], "received": r["counts"]["received"],
                                  "score": r["score"] if parts is not None and not unfinished else (0.0 if unfinished else None),
                                  "unfinished": unfinished,
                                  "status": "rated" if r["score"] is not None else ("unfinished" if unfinished else "pending")})
    for a in est_acts:
        if _est_family(a.fa_output) != "crops":
            continue
        period = _period_of(a.activity_type, a.quarter, a.month)
        due_any = _to_date(a.deadline)
        if not _in_review(period, due_any, g, year, period_filter):
            continue
        covered = _pap_coverage(paps[a.pap_id].offices if a.pap_id in paps else None)
        for o in est_offices:
            if o not in covered:
                continue
            r = activities[a.id][o]
            score = r["score"]
            unfinished = False
            if score is None and g.get("unfinished_rounds") == "zero":
                score, unfinished = 0.0, True
            est_rounds[o].append({"pap_id": a.pap_id, "activity_id": a.id, "period": period, "family": "crops",
                                  "score": score, "unfinished": unfinished,
                                  "status": "rated" if r["score"] is not None else ("unfinished" if unfinished else "pending")})

    m_full = float(monthly_conf["t_points"]) + float(monthly_conf["qn_points"]) + float(monthly_conf["ql_points"])

    def _monthly_score(rs):
        """MISSI / PPS: Timeliness and Quality averaged over the scored months; Quantity from
        the totals (received ÷ workload over those months)."""
        scored = [r for r in rs if r["month_points"] is not None]
        if not scored or not m_full:
            return None
        t = sum(r["month_points"]["t"] for r in scored) / len(scored)
        ql = sum(r["month_points"]["ql"] for r in scored) / len(scored)
        tw = sum(r["workload"] or 0 for r in scored)
        tr = sum((r["received"] or 0) if not r["unfinished"] else 0 for r in scored)
        qn = tr / tw * float(monthly_conf["qn_points"]) if tw else 0.0
        return (t + qn + ql) / m_full * 100

    def _est_pap(o, pap_id):
        rs = [r for r in est_rounds.get(o, []) if r["pap_id"] == pap_id]
        monthly = [r for r in rs if r["family"] == "monthly"]
        others = [r["score"] for r in rs if r["family"] != "monthly" and r["score"] is not None]
        n_monthly = sum(1 for r in monthly if r["month_points"] is not None)
        m = _monthly_score(monthly)
        if m is None:
            score = sum(others) / len(others) if others else None
        else:
            # A PAP mixing families: the monthly score counts once per scored month.
            score = (m * n_monthly + sum(others)) / (n_monthly + len(others))
        return score, len(others) + n_monthly, len(rs)

    def _hh_pap(o, pap_id):
        n_total = sum(1 for r in round_out.get(o, []) if r["pap_id"] == pap_id)
        scores = pap_scores.get(o, {}).get(pap_id, [])
        return (sum(scores) / len(scores) if scores else None), len(scores), n_total

    multipliers = {c["code"]: c["multiplier"] for c in h["classes"]}
    provinces = {}
    for o in est_offices:
        if o in offices:
            continue
        # A domain (Davao City) on its own: its own PAP scores, for its tab and its focal persons.
        dl, hl = [], []
        for pap_id, pap in paps.items():
            score, n_rated, n_total = _est_pap(o, pap_id)
            if n_total:
                dl.append({"pap_id": pap_id, "pap_name": pap.name, "score": score,
                           "rounds_rated": n_rated, "rounds_total": n_total})
            score, n_rated, n_total = _hh_pap(o, pap_id)
            if n_total:
                hl.append({"pap_id": pap_id, "pap_name": pap.name,
                           "weight": float(pap.fa_weight) if pap.fa_weight is not None else None,
                           "score": score, "rounds_rated": n_rated, "rounds_total": n_total})
        provinces.setdefault("_domains", {})[o] = {"paps": hl, "establishment": dl}
    for o in offices:
        pap_list, num, den = [], 0.0, 0.0
        hh_domains = [o] + [d for d, p in DOMAIN_PARENT.items() if p == o]
        for pap_id, pap in paps.items():
            # Davao del Sur's PAP score is the simple average of its own and Davao City's.
            parts = {}
            for d in hh_domains:
                d_score, d_rated, d_total = _hh_pap(d, pap_id)
                if d_total:
                    parts[d] = {"score": d_score, "rounds_rated": d_rated, "rounds_total": d_total}
            if not parts:
                continue
            scored = [x["score"] for x in parts.values() if x["score"] is not None]
            score = sum(scored) / len(scored) if scored else None
            weight = float(pap.fa_weight) if pap.fa_weight is not None else None
            pap_list.append({"pap_id": pap_id, "pap_name": pap.name, "weight": weight, "score": score,
                             "rounds_rated": sum(x["rounds_rated"] for x in parts.values()),
                             "rounds_total": sum(x["rounds_total"] for x in parts.values()),
                             "domains": parts if len(parts) > 1 or o not in parts else None})
            if score is not None and weight:
                num += score * weight
                den += weight
        base = num / den if den else None
        cls = h["province_class"].get(o)
        pcw = multipliers.get(cls, 1.0) if g.get("apply_pcw") else 1.0
        rating = base * pcw if base is not None else None
        capped = False
        if rating is not None and g.get("cap_100", True) and rating > 100:
            rating, capped = 100.0, True
        # Establishment for this province (with its domains averaged in).
        est_list, enum_, eden = [], 0.0, 0.0
        domains = [o] + [d for d, p in DOMAIN_PARENT.items() if p == o]
        for pap_id, pap in paps.items():
            parts = {}
            for d in domains:
                score, n_rated, n_total = _est_pap(d, pap_id)
                if n_total:
                    parts[d] = {"score": score, "rounds_rated": n_rated, "rounds_total": n_total}
            if not parts:
                continue
            scored = [x["score"] for x in parts.values() if x["score"] is not None]
            score = sum(scored) / len(scored) if scored else None
            included = bool(pap.est_included)
            weight = float(pap.est_weight) if included and pap.est_weight is not None else None
            est_list.append({
                "pap_id": pap_id, "pap_name": pap.name, "weight": weight, "included": included, "score": score,
                "rounds_rated": sum(x["rounds_rated"] for x in parts.values()),
                "rounds_total": sum(x["rounds_total"] for x in parts.values()),
                "domains": parts if len(parts) > 1 or o not in parts else None,
            })
            if score is not None and weight:
                enum_ += score * weight
                eden += weight
        est_rating = enum_ / eden if eden else None
        est_capped = False
        if est_rating is not None and g.get("cap_100", True) and est_rating > 100:
            est_rating, est_capped = 100.0, True

        # Overall Field Awards rating: category ratings weighted by category weights;
        # categories without a rating are left out.
        categories = {"Household": rating, "Establishment": est_rating}
        cw = g.get("category_weights") or {"Household": 100}
        onum = sum(categories[c] * cw.get(c, 0) for c in categories if categories[c] is not None)
        oden = sum(cw.get(c, 0) for c in categories if categories[c] is not None)
        provinces[o] = {"paps": sorted(pap_list, key=lambda x: x["pap_name"].lower()), "base": base,
                        "pcw": pcw if g.get("apply_pcw") else None, "class": cls, "rating": rating,
                        "capped": capped, "weights_counted": den,
                        "categories": categories, "overall": onum / oden if oden else None,
                        "establishment": {"paps": sorted(est_list, key=lambda x: x["pap_name"].lower()),
                                          "rating": est_rating, "capped": est_capped, "weights_counted": eden}}
    domains_out = provinces.pop("_domains", {})
    return {"settings": settings, "activities": activities, "rounds": round_out, "provinces": provinces,
            "est_rounds": est_rounds, "domains": domains_out}

@app.get("/api/paps/{pap_id}/fa-scores")
def get_pap_fa_scores(pap_id: str, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Field Awards points per deliverable and province, and the PAP's round scores.
    RSSO/SuperAdmin always; PSO (own province) once the year's ratings are released."""
    pap = db.execute(text("SELECT id, year FROM paps WHERE id = :id"), {"id": pap_id}).fetchone()
    if not pap:
        raise HTTPException(status_code=404, detail="PAP not found")
    if user.portal_role == "PSO":
        if not _ratings_released(db, pap.year) and not _is_office_head(user):
            raise HTTPException(status_code=403, detail="Ratings for this year haven't been released yet.")
        offices = _user_offices(user)
    elif user.portal_role in ("RSSO", "SuperAdmin"):
        offices = list(DOMAIN_OFFICES)
    else:
        raise HTTPException(status_code=403, detail="Not allowed.")
    if not offices:
        return {"pap_id": pap_id, "activities": {}, "rounds": {}, "paps": {}}
    provinces_asked = [o for o in offices if o in PSO_OFFICES]
    result = _fa_compute(db, pap.year, pap_ids=[pap_id], offices=provinces_asked or None)
    def _hh(o):
        prov = result["provinces"].get(o)
        dl = prov["paps"] if prov else (result.get("domains", {}).get(o) or {}).get("paps", [])
        return next((p for p in dl if p["pap_id"] == pap_id), None)
    def _est(o):
        prov = result["provinces"].get(o)
        dl = prov["establishment"]["paps"] if prov else (result.get("domains", {}).get(o) or {}).get("establishment", [])
        return next((p for p in dl if p["pap_id"] == pap_id), None)
    return {
        "pap_id": pap_id,
        "activities": {aid: {o: v for o, v in per.items() if o in offices} for aid, per in result["activities"].items()},
        "rounds": {o: result["rounds"].get(o, []) for o in offices},
        "est_rounds": {o: result["est_rounds"].get(o, []) for o in offices},
        "paps": {o: _hh(o) for o in offices},
        "est_paps": {o: _est(o) for o in offices},
        "settings": {"decimals": result["settings"]["general"]["decimals"],
                     "weights": result["settings"]["household"]["weights"],
                     "missing_output": result["settings"]["household"]["missing_output"],
                     "unfinished_rounds": result["settings"]["general"].get("unfinished_rounds", "leave_out")},
    }

@app.get("/api/fa-ratings/{year}")
def get_fa_ratings(year: int, period: str = "year", user=Depends(verify_session), db: Session = Depends(get_db)):
    """Each province's Field Awards Household rating for the year or mid-year (Jan–Jun)."""
    year = _clean_year(year)
    if period not in ("year", "midyear"):
        raise HTTPException(status_code=400, detail="period must be year or midyear")
    if user.portal_role == "PSO":
        if not _ratings_released(db, year) and not _is_office_head(user):
            raise HTTPException(status_code=403, detail="Ratings for this year haven't been released yet.")
        offices = [user.office] if user.office in PSO_OFFICES else []
    elif user.portal_role in ("RSSO", "SuperAdmin"):
        offices = list(PSO_OFFICES)
    else:
        raise HTTPException(status_code=403, detail="Not allowed.")
    if not offices:
        return {"year": year, "period": period, "provinces": {}}
    result = _fa_compute(db, year, offices=offices, period_filter=None if period == "year" else "midyear")
    # Provincial focal persons (main only, not alternates): the plain average of the
    # scores of the PAPs they handle in their province. PAP weights are not used.
    # Regional focal persons get their own rating later.
    focal_rows = db.execute(text(FOCAL_SELECT + " JOIN paps p ON p.id = fp.pap_id WHERE p.year = :y AND fp.focal_id IS NOT NULL"),
                            {"y": year}).fetchall()
    focal = {}
    for r in focal_rows:
        if r.office not in offices and _province_of(r.office) not in offices:
            continue
        if r.office in result["provinces"]:
            prov = result["provinces"][r.office]
            hh_list, est_list = prov["paps"], prov["establishment"]["paps"]
        else:
            # A domain's focal persons (Davao City) are rated on that domain's scores.
            dom = result.get("domains", {}).get(r.office) or {}
            hh_list, est_list = dom.get("paps", []), dom.get("establishment", [])
        pap = next((x for x in hh_list if x["pap_id"] == r.pap_id), None) or next(
            (x for x in est_list if x["pap_id"] == r.pap_id), None)
        if pap is None:
            continue   # the PAP has no rated rounds (or none in this review period)
        entry = focal.setdefault((r.focal_id, r.office), {
            "focal_id": r.focal_id, "focal_name": r.focal_name, "office": r.office, "paps": [],
        })
        entry["paps"].append({"pap_id": r.pap_id, "pap_name": pap["pap_name"], "score": pap["score"]})
    focal_list = []
    for e in focal.values():
        scores = [x["score"] for x in e["paps"] if x["score"] is not None]
        e["paps"].sort(key=lambda x: (x["pap_name"] or "").lower())
        e["average"] = sum(scores) / len(scores) if scores else None
        focal_list.append(e)
    focal_list.sort(key=lambda e: (e["office"], (e["focal_name"] or "").lower()))
    return {"year": year, "period": period, "provinces": result["provinces"], "rounds": result["rounds"],
            "est_rounds": {o: result["est_rounds"].get(o, []) for o in offices},
            "focal_persons": focal_list,
            "settings": {"decimals": result["settings"]["general"]["decimals"],
                         "apply_pcw": result["settings"]["general"].get("apply_pcw", False),
                         "cap_100": result["settings"]["general"].get("cap_100", True),
                         "midyear_end_month": result["settings"]["general"].get("midyear_end_month", 6),
                         "category_weights": result["settings"]["general"].get("category_weights", {"Household": 100}),
                         "unfinished_rounds": result["settings"]["general"].get("unfinished_rounds", "leave_out")}}

@app.put("/api/rating-settings/{year}/lock")
def set_year_lock(year: int, body: YearLockUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Lock or unlock a year (SuperAdmin/RSSO). Locked: its activities, dates and
    scores can't be changed, nor its rating settings."""
    year = _clean_year(year)
    try:
        exists = db.execute(text("SELECT 1 FROM rating_settings WHERE year = :y"), {"y": year}).fetchone()
        if not exists:
            # Keep the settings in force at the moment of locking with the lock.
            db.execute(
                text("INSERT INTO rating_settings (year, data, updated_by) VALUES (:y, :d, :by)"),
                {"y": year, "d": json.dumps(_rating_settings(db, year)["settings"]), "by": user.id},
            )
        db.execute(text("""
            UPDATE rating_settings
            SET locked = :l, locked_by = :by, locked_at = CASE WHEN :l THEN UTC_TIMESTAMP() ELSE NULL END
            WHERE year = :y
        """), {"l": body.locked, "by": user.id if body.locked else None, "y": year})
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the lock", e)
    audit(db, "year.locked" if body.locked else "year.unlocked", actor=user, target=str(year), request=request)
    return {"year": year, **_rating_settings(db, year)}

def _ratings_released(db, year) -> bool:
    """Whether RSSO has released this PAP year's ratings to PSO accounts."""
    if year is None:
        return False
    row = db.execute(text("SELECT released FROM rating_release WHERE year = :y"), {"y": int(year)}).fetchone()
    return bool(row and row.released)

def _released_years(db) -> list:
    return sorted(
        (int(r.year) for r in db.execute(text("SELECT year FROM rating_release WHERE released = TRUE")).fetchall()),
        reverse=True,
    )

@app.get("/api/ratings/release")
def get_rating_release(user=Depends(verify_session), db: Session = Depends(get_db)):
    """PAP years whose ratings PSO accounts can see."""
    return {"released_years": _released_years(db)}

@app.put("/api/ratings/release/{year}")
def set_rating_release(year: int, body: RatingReleaseUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """Show (released=true) or hide a year's ratings from PSO accounts. SuperAdmin/RSSO only."""
    year = _clean_year(year)
    try:
        exists = db.execute(text("SELECT 1 FROM rating_release WHERE year = :y"), {"y": year}).fetchone()
        params = {"y": year, "r": body.released, "by": user.id}
        if exists:
            db.execute(text("UPDATE rating_release SET released = :r, updated_by = :by WHERE year = :y"), params)
        else:
            db.execute(text("INSERT INTO rating_release (year, released, updated_by) VALUES (:y, :r, :by)"), params)
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error saving the ratings setting", e)
    audit(db, "ratings.released" if body.released else "ratings.hidden", actor=user, target=str(year), request=request)
    return {"success": True, "year": year, "released": body.released, "released_years": _released_years(db)}

# ─────────────────────────────────────────────
# Stats Endpoint
# ─────────────────────────────────────────────
def province_pap_stats(activities, today, days_ahead: int = 30) -> dict:
    """
    activities: [{"deadline": date, "submitted": date-or-None}] for one province and one PAP year.
    Overdue = past its deadline and not submitted. Due soon = due within days_ahead and not submitted.
    """
    states = [
        deliverable_state(a["deadline"], a["submitted"] or None, today, days_ahead)
        for a in activities
    ]
    total = len(states)
    submitted = sum(1 for st in states if st in ("on_time", "late"))
    overdue = states.count("overdue")
    due_soon = states.count("due_soon")
    return {
        "activities_total": total,
        "activities_submitted": submitted,
        "activities_overdue": overdue,
        "activities_due_soon": due_soon,
    }

@app.get("/api/stats")
def get_stats(user=Depends(verify_session), db: Session = Depends(get_db)):
    # PSO accounts get their own province's figures: its staff and its PAP progress
    # for the current PAP year.
    if user.portal_role == "PSO":
        try:
            office = user.office
            year = _pap_years(db)["default_year"]
            staff_count = db.execute(
                text("SELECT COUNT(*) FROM personnel WHERE office = :office"), {"office": office}
            ).scalar() or 0
            paps_count = db.execute(
                text("SELECT COUNT(*) FROM paps WHERE year = :year"), {"year": year}
            ).scalar() or 0
            rows = db.execute(text("""
                SELECT COALESCE(ps.due_end, pm.deadline) AS deadline, ps.actual_submission AS submitted, p.offices
                FROM pap_monitoring pm
                JOIN paps p ON p.id = pm.pap_id
                LEFT JOIN pap_submissions ps
                       ON ps.pap_monitoring_id = pm.id AND ps.office = :office
                WHERE p.year = :year
            """), {"office": office, "year": year}).fetchall()
            activities = [{"deadline": r.deadline, "submitted": r.submitted} for r in rows
                          if office in _pap_coverage(r.offices)]
            result = {
                "scope": "province",
                "office": office,
                "year": year,
                "staff_count": staff_count,
                "paps_count": paps_count,
            }
            result.update(province_pap_stats(activities, _manila_today()))
            return result
        except Exception as e:
            raise server_error("Error calculating stats", e)

    try:
        staff_count = db.execute(text("SELECT COUNT(*) FROM personnel")).scalar() or 0
        pending_leaves = db.execute(text("SELECT COUNT(*) FROM leave_requests WHERE status = 'pending'")).scalar() or 0
        
        # Activities that no office has submitted yet
        pending_activities = db.execute(text("""
            SELECT COUNT(*) FROM pap_monitoring pm
            WHERE NOT EXISTS (
                SELECT 1 FROM pap_submissions ps
                WHERE ps.pap_monitoring_id = pm.id AND ps.actual_submission IS NOT NULL
            )
        """)).scalar() or 0
        
        upcoming_trainings = db.execute(
            text("SELECT COUNT(*) FROM trainings WHERE training_date >= CURRENT_DATE")
        ).scalar() or 0
        
        return {
            "scope": "region",
            "staff_count": staff_count,
            "pending_leaves": pending_leaves,
            "pending_activities": pending_activities,
            "upcoming_trainings": upcoming_trainings
        }
    except Exception as e:
        raise server_error("Error calculating stats", e)

# ─────────────────────────────────────────────
# Links Endpoints
# ─────────────────────────────────────────────
@app.get("/api/links")
def get_links(user=Depends(verify_session), db: Session = Depends(get_db)):
    rows = db.execute(text("SELECT * FROM links ORDER BY category, label")).fetchall()
    return [dict(r._mapping) for r in rows]

@app.post("/api/links")
def add_link(body: LinkCreate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    url = _require_web_url(body.url, "Link")
    if not url:
        raise HTTPException(status_code=400, detail="Link is required.")
    new_id = str(uuid.uuid4())
    try:
        db.execute(text("""
            INSERT INTO links (id, label, url, category, description)
            VALUES (:id, :label, :url, :category, :description)
        """), {
            "id": new_id, "label": body.title, "url": url,
            "category": body.category, "description": body.description
        })
        db.commit()
        row = db.execute(text("SELECT * FROM links WHERE id = :id"), {"id": new_id}).fetchone()
        audit(db, "link.added", actor=user, target=url, request=request)
        return {"success": True, "data": dict(row._mapping)}
    except Exception as e:
        db.rollback()
        raise server_error("Error creating link", e)

@app.put("/api/links/{id}")
def update_link(id: str, body: LinkCreate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    url = _require_web_url(body.url, "Link")
    if not url:
        raise HTTPException(status_code=400, detail="Link is required.")
    try:
        result = db.execute(text("""
            UPDATE links
            SET label = :label, url = :url, category = :category, description = :description
            WHERE id = :id
        """), {
            "label": body.title, "url": url, "category": body.category,
            "description": body.description, "id": id
        })
        db.commit()
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Link not found")
        row = db.execute(text("SELECT * FROM links WHERE id = :id"), {"id": id}).fetchone()
        audit(db, "link.updated", actor=user, target=id, request=request)
        return {"success": True, "data": dict(row._mapping)}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error updating link", e)

@app.delete("/api/links/{id}")
def delete_link(id: str, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    try:
        db.execute(text("DELETE FROM links WHERE id = :id"), {"id": id})
        db.commit()
        audit(db, "link.deleted", actor=user, target=id, request=request)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error deleting link", e)

# ─────────────────────────────────────────────
# Leave & WFH Endpoints
# ─────────────────────────────────────────────
@app.get("/api/leaves")
def get_leaves(user=Depends(verify_leave_user), db: Session = Depends(get_db)):
    """
    PSO accounts see only their own requests (the Leave page is for the regional office).
    Remarks can be personal (sick leave), so only the person and SuperAdmin/RSSO see them.
    """
    query = """
        SELECT lr.*, p.name as staff_name, p.office as staff_office
        FROM leave_requests lr
        JOIN personnel p ON lr.staff_id = p.id
    """
    params = {}
    if user.portal_role == "PSO":
        query += " WHERE lr.staff_id = :me"
        params["me"] = user.id
    rows = db.execute(text(query + " ORDER BY lr.start_date DESC"), params).fetchall()
    is_admin = user.portal_role in ("SuperAdmin", "RSSO")
    leaves = []
    for r in rows:
        d = dict(r._mapping)
        if not is_admin and d.get("staff_id") != user.id:
            d["notes"] = None
        leaves.append(d)
    return leaves

@app.post("/api/leaves")
def add_leave(body: LeaveCreate, request: Request, user=Depends(verify_leave_user), db: Session = Depends(get_db)):
    new_id = str(uuid.uuid4())
    if user.portal_role != "SuperAdmin" and user.id != body.staff_id:
        raise HTTPException(status_code=403, detail="You can only submit leaves/schedules for yourself.")
    if body.leave_type not in LEAVE_TYPES:
        raise HTTPException(status_code=400, detail="Unknown leave type.")
    if body.end_date < body.start_date:
        raise HTTPException(status_code=400, detail="The end date can't be before the start date.")
    if (body.end_date - body.start_date).days > 366:
        raise HTTPException(status_code=400, detail="A single request can cover at most one year.")
    if not db.execute(text("SELECT 1 FROM personnel WHERE id = :id"), {"id": body.staff_id}).fetchone():
        raise HTTPException(status_code=400, detail="Staff member not found.")

    try:
        db.execute(text("""
            INSERT INTO leave_requests (id, staff_id, start_date, end_date, leave_type, notes, status)
            VALUES (:id, :staff_id, :start_date, :end_date, :leave_type, :notes, :status)
        """), {
            "id": new_id, "staff_id": body.staff_id,
            "start_date": body.start_date, "end_date": body.end_date,
            "leave_type": body.leave_type, "notes": body.remarks,
            "status": "approved" if user.portal_role == "SuperAdmin" else "pending"
        })
        db.commit()
        

        row = db.execute(text("SELECT * FROM leave_requests WHERE id = :id"), {"id": new_id}).fetchone()
        return {"success": True, "data": dict(row._mapping)}
    except Exception as e:
        db.rollback()
        raise server_error("Error logging leave", e)

@app.patch("/api/leaves/{id}/status")
def update_leave_status(id: str, body: LeaveStatusUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    """
    A leave request goes pending → approved or pending → denied, once.
    To change a decision, delete the request and file it again.
    Staff status follows approved leaves automatically (see effective_status).
    """
    if not _may_use_leave(user):
        raise HTTPException(status_code=403, detail="The leave schedule is for SOCD only.")
    if body.status not in LEAVE_DECISIONS:
        raise HTTPException(status_code=400, detail="Status must be approved or denied.")
    row = db.execute(text("SELECT status, staff_id FROM leave_requests WHERE id = :id"), {"id": id}).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Leave request not found")
    if row.status != "pending":
        raise HTTPException(status_code=409, detail=f"This request was already {row.status}.")
    if row.staff_id == user.id and user.portal_role != "SuperAdmin":
        raise HTTPException(status_code=403, detail="Someone else has to decide on your own leave request.")
    try:
        db.execute(text("""
            UPDATE leave_requests
            SET status = :status, approver_id = :approver_id
            WHERE id = :id AND status = 'pending'
        """), {"status": body.status, "approver_id": user.id, "id": id})
        db.commit()
        audit(db, f"leave.{body.status}", actor=user, target=id, request=request)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error updating status", e)

@app.delete("/api/leaves/{id}")
def delete_leave(id: str, request: Request, user=Depends(verify_leave_user), db: Session = Depends(get_db)):
    row = db.execute(text("SELECT * FROM leave_requests WHERE id = :id"), {"id": id}).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Leave request not found")
    
    lr = dict(row._mapping)
    if user.portal_role != "SuperAdmin" and user.id != lr["staff_id"]:
        raise HTTPException(status_code=403, detail="You can only delete your own leave requests.")
        
    try:
        db.execute(text("DELETE FROM leave_requests WHERE id = :id"), {"id": id})
        db.commit()
        audit(db, "leave.deleted", actor=user, target=id, request=request)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error deleting leave request", e)


# ─────────────────────────────────────────────
# Comms & Announcements
# Audience is "ALL" or a comma-separated list of offices.
# SuperAdmin/RSSO see and manage every announcement; everyone else sees the
# ones addressed to everyone or to their own office.
# ─────────────────────────────────────────────
ANNOUNCEMENT_OFFICES = ["ORD", "CRASD", "SOCD"] + PSO_OFFICES

class AnnouncementIn(BaseModel):
    title: str
    body: str
    audience: List[str] = []      # empty or ["ALL"] = everyone
    link_url: Optional[str] = None
    pinned: bool = False

def clean_audience(offices: List[str]) -> str:
    chosen = [o.strip() for o in offices if o and o.strip()]
    if not chosen or "ALL" in chosen:
        return "ALL"
    unknown = [o for o in chosen if o not in ANNOUNCEMENT_OFFICES]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown office: {', '.join(unknown)}")
    # Keep the official order and drop duplicates.
    return ",".join(o for o in ANNOUNCEMENT_OFFICES if o in chosen)

def announcement_visible(audience: str, portal_role: Optional[str], office: Optional[str]) -> bool:
    if portal_role in ("SuperAdmin", "RSSO"):
        return True
    if not audience or audience == "ALL":
        return True
    return bool(office) and office in audience.split(",")

def _announcement_params(body: AnnouncementIn) -> dict:
    title = (body.title or "").strip()
    text_body = (body.body or "").strip()
    if not title:
        raise HTTPException(status_code=400, detail="Title is required.")
    if len(title) > 200:
        raise HTTPException(status_code=400, detail="Title must be 200 characters or fewer.")
    if not text_body:
        raise HTTPException(status_code=400, detail="Message is required.")
    if len(text_body) > 5000:
        raise HTTPException(status_code=400, detail="Message must be 5,000 characters or fewer.")
    return {
        "title": title,
        "body": text_body,
        "audience": clean_audience(body.audience),
        "link_url": _require_web_url(body.link_url, "Link"),
        "pinned": bool(body.pinned),
    }

ANNOUNCEMENT_SELECT = """
    SELECT a.*, p.name AS author_name
    FROM announcements a
    LEFT JOIN personnel p ON p.id = a.created_by
"""

def _announcement_dict(row) -> dict:
    d = dict(row._mapping)
    d["audience"] = [] if d.get("audience") in (None, "", "ALL") else d["audience"].split(",")
    d["pinned"] = bool(d.get("pinned"))
    return d

@app.get("/api/announcements")
def list_announcements(limit: Optional[int] = None, user=Depends(verify_session), db: Session = Depends(get_db)):
    """Announcements the signed-in user may see, pinned first, newest first."""
    rows = db.execute(text(ANNOUNCEMENT_SELECT + " ORDER BY a.pinned DESC, a.created_at DESC")).fetchall()
    visible = [
        _announcement_dict(r) for r in rows
        if announcement_visible(r.audience, user.portal_role, user.office)
    ]
    if limit is not None and limit > 0:
        visible = visible[:limit]
    return visible

@app.post("/api/announcements")
def create_announcement(body: AnnouncementIn, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    params = _announcement_params(body)
    new_id = str(uuid.uuid4())
    try:
        db.execute(text("""
            INSERT INTO announcements (id, title, body, audience, link_url, pinned, created_by)
            VALUES (:id, :title, :body, :audience, :link_url, :pinned, :created_by)
        """), {**params, "id": new_id, "created_by": user.id})
        db.commit()
    except Exception as e:
        db.rollback()
        raise server_error("Error posting announcement", e)
    row = db.execute(text(ANNOUNCEMENT_SELECT + " WHERE a.id = :id"), {"id": new_id}).fetchone()
    audit(db, "announcement.posted", actor=user, target=params["title"], request=request)
    return {"success": True, "data": _announcement_dict(row)}

@app.put("/api/announcements/{id}")
def update_announcement(id: str, body: AnnouncementIn, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    params = _announcement_params(body)
    try:
        result = db.execute(text("""
            UPDATE announcements
            SET title = :title, body = :body, audience = :audience, link_url = :link_url, pinned = :pinned
            WHERE id = :id
        """), {**params, "id": id})
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Announcement not found")
        db.commit()
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error updating announcement", e)
    row = db.execute(text(ANNOUNCEMENT_SELECT + " WHERE a.id = :id"), {"id": id}).fetchone()
    audit(db, "announcement.updated", actor=user, target=id, request=request)
    return {"success": True, "data": _announcement_dict(row)}

@app.delete("/api/announcements/{id}")
def delete_announcement(id: str, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    try:
        result = db.execute(text("DELETE FROM announcements WHERE id = :id"), {"id": id})
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Announcement not found")
        db.commit()
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error deleting announcement", e)
    audit(db, "announcement.deleted", actor=user, target=id, request=request)
    return {"success": True}

# ─────────────────────────────────────────────
# Trainings Endpoints
# Everyone signed in can see trainings and sign up themselves.
# SuperAdmin and RSSO add, edit and delete trainings and record attendance.
# ─────────────────────────────────────────────
def _require_web_url(value: Optional[str], label: str) -> Optional[str]:
    """Allow only http(s) links, so a saved link can't run script when clicked."""
    if not value or not value.strip():
        return None
    value = value.strip()
    if not value.lower().startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail=f"{label} must start with http:// or https://")
    return value

def _training_params(body: TrainingCreate) -> dict:
    if body.mode not in TRAINING_MODES:
        raise HTTPException(status_code=400, detail="Mode must be in-person, online or hybrid.")
    if not body.title.strip():
        raise HTTPException(status_code=400, detail="Title is required.")
    if body.end_date and body.end_date < body.training_date:
        raise HTTPException(status_code=400, detail="End date cannot be before the start date.")
    return {
        "title": body.title.strip(),
        "training_date": body.training_date,
        "end_date": body.end_date,
        "mode": body.mode,
        "venue": body.venue or None,
        "organizer": body.organizer or None,
        "description": body.description or None,
        "materials_url": _require_web_url(body.materials_url, "Materials link"),
    }

def _training_exists(db: Session, id: str) -> None:
    if not db.execute(text("SELECT id FROM trainings WHERE id = :id"), {"id": id}).fetchone():
        raise HTTPException(status_code=404, detail="Training not found")

@app.get("/api/trainings")
def get_trainings(user=Depends(verify_session), db: Session = Depends(get_db)):
    trainings = [dict(r._mapping) for r in db.execute(
        text("SELECT * FROM trainings ORDER BY training_date DESC, title")
    ).fetchall()]
    attendees = db.execute(text("""
        SELECT ta.training_id, ta.staff_id, ta.attended, p.name, p.office
        FROM training_attendees ta
        JOIN personnel p ON ta.staff_id = p.id
        ORDER BY p.name
    """)).fetchall()
    by_training: dict = {}
    for a in attendees:
        by_training.setdefault(a.training_id, []).append({
            "staff_id": a.staff_id,
            "name": a.name,
            "office": a.office,
            "attended": bool(a.attended),
        })
    for t in trainings:
        t["attendees"] = by_training.get(t["id"], [])
    return trainings

@app.post("/api/trainings")
def add_training(body: TrainingCreate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    params = _training_params(body)
    params.update({"id": str(uuid.uuid4()), "created_by": user.id})
    try:
        db.execute(text("""
            INSERT INTO trainings
            (id, title, training_date, end_date, mode, venue, organizer, description, materials_url, created_by)
            VALUES (:id, :title, :training_date, :end_date, :mode, :venue, :organizer, :description, :materials_url, :created_by)
        """), params)
        db.commit()
        audit(db, "training.added", actor=user, target=params["title"], request=request)
        return {"success": True, "id": params["id"]}
    except Exception as e:
        db.rollback()
        raise server_error("Error creating training", e)

@app.put("/api/trainings/{id}")
def update_training(id: str, body: TrainingCreate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    _training_exists(db, id)
    params = _training_params(body)
    params["id"] = id
    try:
        db.execute(text("""
            UPDATE trainings
            SET title = :title, training_date = :training_date, end_date = :end_date, mode = :mode,
                venue = :venue, organizer = :organizer, description = :description, materials_url = :materials_url
            WHERE id = :id
        """), params)
        db.commit()
        audit(db, "training.updated", actor=user, target=id, request=request)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error updating training", e)

@app.delete("/api/trainings/{id}")
def delete_training(id: str, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    try:
        db.execute(text("DELETE FROM training_attendees WHERE training_id = :id"), {"id": id})
        db.execute(text("DELETE FROM trainings WHERE id = :id"), {"id": id})
        db.commit()
        audit(db, "training.deleted", actor=user, target=id, request=request)
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error deleting training", e)

@app.post("/api/trainings/{id}/register")
def register_for_training(id: str, user=Depends(verify_session), db: Session = Depends(get_db)):
    _training_exists(db, id)
    try:
        db.execute(text("""
            INSERT IGNORE INTO training_attendees (training_id, staff_id) VALUES (:tid, :sid)
        """), {"tid": id, "sid": user.id})
        db.commit()
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error signing up", e)

@app.delete("/api/trainings/{id}/register")
def withdraw_from_training(id: str, user=Depends(verify_session), db: Session = Depends(get_db)):
    try:
        db.execute(text("""
            DELETE FROM training_attendees WHERE training_id = :tid AND staff_id = :sid
        """), {"tid": id, "sid": user.id})
        db.commit()
        return {"success": True}
    except Exception as e:
        db.rollback()
        raise server_error("Error withdrawing", e)

@app.patch("/api/trainings/{id}/attendance/{staff_id}")
def set_training_attendance(id: str, staff_id: str, body: AttendanceUpdate, request: Request, user=Depends(verify_superadmin), db: Session = Depends(get_db)):
    try:
        result = db.execute(text("""
            UPDATE training_attendees SET attended = :attended
            WHERE training_id = :tid AND staff_id = :sid
        """), {"attended": body.attended, "tid": id, "sid": staff_id})
        db.commit()
        if result.rowcount == 0:
            exists = db.execute(text("""
                SELECT 1 FROM training_attendees WHERE training_id = :tid AND staff_id = :sid
            """), {"tid": id, "sid": staff_id}).fetchone()
            if not exists:
                raise HTTPException(status_code=404, detail="This person is not signed up for the training.")
        audit(db, "training.attendance", actor=user, target=f"{id}/{staff_id}", request=request)
        return {"success": True}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise server_error("Error updating attendance", e)