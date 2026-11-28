"use strict";

const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { JWT_SECRET } = require("../config");
const JWT_EXPIRES = "1h";
const REFRESH_EXPIRES = "7d";
const BCRYPT_ROUNDS = 10;

function generateToken(username, tokenVersion = 1) {
  return jwt.sign({ username: String(username).slice(0, 30), tv: tokenVersion, typ: "access" }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

function generateRefreshToken(username, tokenVersion = 1) {
  return jwt.sign({ username: String(username).slice(0, 30), tv: tokenVersion, typ: "refresh" }, JWT_SECRET, { expiresIn: REFRESH_EXPIRES });
}

function verifyToken(token) {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.typ && decoded.typ !== "access") {
      return { valid: false, username: null, tokenVersion: 0 };
    }
    return { valid: true, username: decoded.username, tokenVersion: decoded.tv ?? 1 };
  } catch {
    return { valid: false, username: null, tokenVersion: 0 };
  }
}

function verifyRefreshToken(token) {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.typ !== "refresh") {
      return { valid: false, username: null, tokenVersion: 0 };
    }
    return { valid: true, username: decoded.username, tokenVersion: decoded.tv ?? 1 };
  } catch {
    return { valid: false, username: null, tokenVersion: 0 };
  }
}

function parseCookies(req) {
  const out = {};
  const header = req && req.headers && req.headers.cookie;
  if (!header || typeof header !== "string") return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function isTokenCurrent(authResult, player) {
  if (!authResult || !authResult.valid) return false;
  if (!player) return true;
  return (authResult.tokenVersion ?? 1) >= (player.tokenVersion ?? 1);
}

async function hashPassword(plain) {
  if (!plain) return "";
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

async function comparePassword(plain, hashed) {
  if (!hashed) return false;
  return bcrypt.compare(plain, hashed);
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers["authorization"];
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Missing or invalid Authorization header" }));
    return;
  }
  const token = authHeader.slice(7);
  const result = verifyToken(token);
  if (!result.valid) {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Invalid or expired token" }));
    return;
  }
  req.authUsername = result.username;
  next();
}

function wsAuth(req) {
  const params = new URL(req.url, "http://localhost").searchParams;
  const token = params.get("token");
  if (!token) return { authenticated: false, username: null, tokenVersion: 0 };
  const result = verifyToken(token);
  return { authenticated: result.valid, username: result.username, tokenVersion: result.tokenVersion };
}

module.exports = { generateToken, generateRefreshToken, verifyToken, verifyRefreshToken, parseCookies, isTokenCurrent, hashPassword, comparePassword, authMiddleware, wsAuth, JWT_SECRET };
