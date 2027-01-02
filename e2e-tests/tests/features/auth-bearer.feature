Feature: Auth-bearer Authentication
    Backgrounds: int/web-server
    given Resource Server as Web Server
    given Profile Path as "/me"
    given Token Path as "/token"
    given Resources Path as "/api/resources"
    given Resource Path as "/api/resource"
    given Resource Delete Route as "{Resource Path}/:id"
    given REST Home as "{Resource Server}/static/rest.html"
    given Logout Path as "/logout"

    start the "check auth" route at Profile Path
    start the "create auth token" route at Token Path
    start the "auth logout" route at Logout Path
    start the "auth resources" route at Resources Path
    start the "auth resource get" route at Resource Path
    start the "auth resource delete" route at Resource Delete Route

    given Authorization Server as "{Resource Server}{Token Path}"
    given Profile API as "{Resource Server}{Profile Path}"
    given Resources API as "{Resource Server}{Resources Path}"
    given Resource API as "{Resource Server}{Resource Path}"
    given Resource Delete API as "{Resource Server}{Resource Delete Route}"
    given Logout as "{Resource Server}/logout?post_logout_redirect_uri={Web Server}/static/loggedOut"

    given OK as 200
    given Unauthorized as 401
    given Bad Request as 400

    visitors without an identity can read "unrestricted"
    serve files at "/static" from "files/rest"
    webserver is listening for "auth-bearer"
    make auth scheme "bearer"
    API user agent is "curl/8.5.0"


    A resource is deleted at the address its id names under the resource route, whose response is empty.
    Wayfare: Delete the resource
    given Deleted Resource as "{Resource API}/{resource.id}"
    given deleted response as make an HTTP DELETE to Deleted Resource
    variable deleted response.status is 204
    waypoint the resource is deleted
    Scenario: Fail authentication without an auth header
        go to the REST Home webpage
        # RFC 6750: missing Authorization header -> 401 Unauthorized
        given profile response as make an HTTP GET to Profile API
        variable profile response.status is Unauthorized

    Scenario: Fail authentication with browser user agent
        API user agent is "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        given profile response as make an HTTP GET to Profile API
        variable profile response.status is Unauthorized

    Scenario: Check pre-existing authentication token
        API user agent is "curl/8.5.0"
        given testtoken as "test-token"
        change server auth token to testtoken
        use Authorization Bearer header with testtoken
        given profile response as make an HTTP GET to Profile API
        variable profile response.status is OK

    Scenario: Create authentication token
        given token response as request OAuth 2.0 access token from Authorization Server
        variable token response.status is OK
        variable token response.json.access_token is "newToken"
        given profile response as make an HTTP GET to Profile API
        variable profile response.status is OK

    Scenario: Logout authentication token
        perform OAuth 2.0 logout from Logout
        given profile response as make an HTTP GET to Profile API
        variable profile response.status is Unauthorized

    Scenario: Resources only accept application/json
        given token response as request OAuth 2.0 access token from Authorization Server
        variable token response.status is OK
        given resources response as make an HTTP GET to Resources API
        variable resources response.status is Unauthorized
        variable resources response.text is "Must use application/json, not */*"

    Scenario: filter list of resources
        given token response as request OAuth 2.0 access token from Authorization Server
        variable token response.status is OK
        given list response as accept "application/json" using HTTP GET to Resources API
        variable list response.status is OK
        exactly 3, show JSON response of list response.json
        exactly 2, whose "name" matches "Include", show JSON response of list response.json
        for each resource of whose "name" matches "Include", show JSON response of list response.json: the resource is deleted
        given second response as accept "application/json" using HTTP GET to Resources API
        exactly 1, show JSON response of second response.json
