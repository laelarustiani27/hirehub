<?php
// =====================================================================
// server/fungsi.php -- Kompatibilitas file lama UTS
// ---------------------------------------------------------------------
// Fungsi-fungsi lama kini berada di lokasi yang lebih terorganisir:
//   kirim()            -> server/helpers/response.php
//   ambil_token()      -> server/helpers/request.php
//   catat_log()        -> server/helpers/logger.php
//   batasi_request()   -> server/middleware/rate_limit.php
//   wajib_login()      -> server/middleware/auth.php
//   wajib_admin()      -> server/middleware/role.php
// Nama fungsi tetap sama, sehingga kode lama yang memanggilnya tetap jalan.
// =====================================================================

require_once __DIR__ . '/helpers/response.php';
require_once __DIR__ . '/helpers/request.php';
require_once __DIR__ . '/helpers/logger.php';
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/role.php';
