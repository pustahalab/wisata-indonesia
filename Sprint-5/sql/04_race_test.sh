#!/usr/bin/env bash
# Uji race condition di PostgreSQL: 10 sesi paralel memesan 1 kamar & 1 unit terakhir.
# Hasil yang diharapkan: tepat 1 berhasil, 9 ditolak NOT_AVAILABLE, stok tidak pernah minus.
# Pakai:  DATABASE_URL=postgres://... ./sql/04_race_test.sh      (atau: PSQL="psql -d nama_db")
set -u
PSQL=${PSQL:-psql "${DATABASE_URL:-}"}
OWNER_A=11111111-1111-1111-1111-111111111111
OWNER_T=22222222-2222-2222-2222-222222222222
$PSQL -qAt -c "SELECT 1" >/dev/null || { echo "Tidak dapat terhubung ke database"; exit 2; }

ROOM=$($PSQL -qAt -c "SELECT room_id FROM accommodation_rooms r JOIN accommodations a USING (accommodation_id) WHERE a.name='Homestay Desa Wisata Candirejo' AND r.room_type='Kamar Keluarga'")
JIP=$($PSQL -qAt -c "SELECT transport_id FROM transport_services WHERE service_name='Jip Wisata Merapi'")
D=$($PSQL -qAt -c "SELECT CURRENT_DATE + 40")
$PSQL -qAt -c "SELECT fn_set_room_calendar('$OWNER_A','$ROOM','$D','$D','{\"total_rooms\":1}'); SELECT fn_set_transport_calendar('$OWNER_T','$JIP','$D','$D','{\"units_total\":1}')" >/dev/null

TMP=$(mktemp -d)
for i in $(seq 1 10); do
  ( $PSQL -qAt -c "SELECT fn_reserve_room('RACE-R$i-$$','$ROOM','$D',('$D'::date+1),1)" >"$TMP/r$i" 2>&1 ) &
  ( $PSQL -qAt -c "SELECT fn_reserve_transport('RACE-T$i-$$','$JIP','$D',NULL,1)"       >"$TMP/t$i" 2>&1 ) &
done
wait
ok_r=$(grep -l "RACE-R" "$TMP"/r* | wc -l); fail_r=$(grep -l "NOT_AVAILABLE" "$TMP"/r* | wc -l)
ok_t=$(grep -l "RACE-T" "$TMP"/t* | wc -l); fail_t=$(grep -l "NOT_AVAILABLE" "$TMP"/t* | wc -l)
booked_r=$($PSQL -qAt -c "SELECT booked FROM fn_room_calendar('$ROOM','$D','$D')")
booked_t=$($PSQL -qAt -c "SELECT booked FROM fn_transport_calendar('$JIP','$D','$D')")
echo "Kamar    : berhasil=$ok_r ditolak=$fail_r terpesan=$booked_r"
echo "Transport: berhasil=$ok_t ditolak=$fail_t terpesan=$booked_t"
# bersihkan
$PSQL -qAt -c "SELECT fn_cancel_room(booking_ref) FROM room_reservations WHERE booking_ref LIKE 'RACE-R%' AND status='active'; SELECT fn_cancel_transport(booking_ref) FROM transport_reservations WHERE booking_ref LIKE 'RACE-T%' AND status='active'; DELETE FROM room_calendar WHERE room_id='$ROOM' AND calendar_date='$D'; DELETE FROM transport_calendar WHERE transport_id='$JIP' AND calendar_date='$D'" >/dev/null
rm -rf "$TMP"
if [ "$ok_r" = 1 ] && [ "$fail_r" = 9 ] && [ "$booked_r" = 1 ] && [ "$ok_t" = 1 ] && [ "$fail_t" = 9 ] && [ "$booked_t" = 1 ]; then
  echo "RACE TEST LULUS"; else echo "RACE TEST GAGAL"; exit 1; fi
