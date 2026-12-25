given smoke_read as "ok"
variable smoke_read is "ok"

variable THIS_PLACE exists
variable BASE_URL exists

if variable THIS_PLACE is "local" then variable BASE_URL is "http://localhost:8123"
if variable THIS_PLACE is "prod" then variable BASE_URL is "https://production.com"
if variable THIS_PLACE is "prod" then variable TIMEOUT is "5000"
