Legends of the Arena — Linux x64 Portable
==========================================

Requirements: Linux x86_64, glibc compatible with Node.js 22.12 (tested build host: Ubuntu/Mint family).

Play:
  ./Play\ Legends\ of\ the\ Arena.sh

Stop servers (without closing the browser for other sites):
  ./Stop\ Legends\ of\ the\ Arena.sh

Mobile LAN (optional, explicit menu entry in .deb install; portable uses default keyboard unless you set LOA_PACKAGE_MOBILE_LAN=1 in the play script copy):
  Standard play does NOT expose mobile on LAN.

Firewall (optional, manual sudo):
  ./Configure\ Mobile\ LAN\ Firewall.sh

Notes:
- No system Node.js or npm required.
- Paths with spaces are supported.
- Partitions mounted with noexec may block bundled node; copy to your home directory.
- Closing the browser tab does not stop the game servers.