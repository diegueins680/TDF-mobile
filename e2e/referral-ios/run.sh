set -eu -o pipefail
export PGHOST="$RUNNER_TEMP/pgsocket" PGDATABASE=postgres
mkdir -p "$PGHOST"
initdb -D "$RUNNER_TEMP/pg-referral" -A trust --encoding=UTF8
pg_ctl -D "$RUNNER_TEMP/pg-referral" -l "$RUNNER_TEMP/pg.log" -o "-k $PGHOST -c listen_addresses=''" -w start
export TEST_DB="host=$PGHOST dbname=postgres"
psql -v ON_ERROR_STOP=1 -f e2e/referral-ios/fixture.sql -f backend/tdf-hq/sql/2026-11-30_community_referrals.sql -f e2e/referral-ios/native-fixture.sql
"$RUNNER_TEMP/bin/referral-api" > "$RUNNER_TEMP/referral-api.log" 2>&1 &
api_pid=$!
trap 'kill "$api_pid" || true; pg_ctl -D "$RUNNER_TEMP/pg-referral" -w stop' EXIT
for i in {1..30}; do
  if curl -s -o /dev/null http://127.0.0.1:18128/community-referrals/code; then break; fi
  sleep 1
done
cd e2e/referral-ios
xcodegen generate
runtime=$(xcrun simctl list runtimes -j | python3 -c 'import json,sys; print(max((r for r in json.load(sys.stdin)["runtimes"] if r["isAvailable"] and ".iOS-" in r["identifier"]),key=lambda r:tuple(map(int,r["version"].split("."))))["identifier"])')
for role in Issuer Recipient; do
  device=$(xcrun simctl create "Referral-$role" com.apple.CoreSimulator.SimDeviceType.iPhone-16 "$runtime")
  xcrun simctl boot "$device"
  xcrun simctl bootstatus "$device" -b
  xcrun simctl install "$device" "$RUNNER_TEMP/build/TDFRecords.app"
  if [ "$role" = Recipient ]; then
    export TEST_RUNNER_REFERRAL_CODE=$(psql -Atc 'SELECT code FROM community_referral_code WHERE owner_party_id=3')
    test -n "$TEST_RUNNER_REFERRAL_CODE"
  fi
  xcodebuild test -scheme ReferralCheck -destination "id=$device" -parallel-testing-enabled NO -only-testing:"ReferralTests/ReferralTests/test$role" -resultBundlePath "$RUNNER_TEMP/referral-$role.xcresult" CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM=
  xcrun simctl shutdown "$device"
done
check=$(psql -Atc "SELECT count(*) FROM community_referral_claim WHERE referrer_party_id=3 AND referred_party_id=4 AND consented_at IS NOT NULL")
test "$check" = 1
test "$(psql -Atc "SELECT count(distinct party_id) FROM api_token WHERE label LIKE 'password-login:%' AND party_id IN (3,4)")" = 2
echo "Verified two iPhone password sessions and one consented attribution." | tee "$RUNNER_TEMP/referral-result.txt"
