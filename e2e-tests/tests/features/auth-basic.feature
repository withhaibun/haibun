Feature: Auth-basic Authentication

    Backgrounds: int/web-server
    given Resource Server as Web Server
    given Resources Path as "/api/resources"
    given Resource Path as "/api/resource"
    given Resources API as "{Resource Server}{Resources Path}"
    given Profile Path as "/me"
    given Resource Delete Route as "{Resource Path}/:id"
    given REST Home as "{Resource Server}/static/rest.html"

    start the "check auth" route at Profile Path
    start the "auth resources" route at Resources Path
    start the "auth resource get" route at Resource Path
    start the "auth resource delete" route at Resource Delete Route

    given Profile API as "{Resource Server}{Profile Path}"
    given Resource API as "{Resource Server}{Resource Path}"

    given OK as 200
    given Unauthorized as 401

    visitors without an identity can read "unrestricted"
    serve files at "/static" from "files/rest"
    webserver is listening for "auth-basic"
    make auth scheme "basic"
    API user agent is "curl/8.5.0"


    A resource is deleted at the address its id names under the resource route, whose response is empty.
    Wayfare: Delete the resource
    given Deleted Resource as "{Resource API}/{resource.id}"
    given deleted response as make an HTTP DELETE to Deleted Resource
    variable deleted response.status is 204
    waypoint the resource is deleted
    Scenario: Fail authentication 
        go to the REST Home webpage

        given profile response as make an HTTP GET to Profile API
        variable profile response.status is Unauthorized

    Scenario: Fail authentication with browser user agent
        API user agent is "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        given profile response as make an HTTP GET to Profile API
        variable profile response.status is Unauthorized

    Scenario: Pass authentication
        API user agent is "curl/8.5.0"
        use Authorization Basic header with "foo:bar"
        go to the REST Home webpage
        given profile response as make an HTTP GET to Profile API
        variable profile response.status is OK

    Scenario: Resources only accept application/json
        given resources response as make an HTTP GET to Resources API
        variable resources response.status is Unauthorized

    Scenario: filter list of resources
        given list response as accept "application/json" using HTTP GET to Resources API
        variable list response.status is OK
        exactly 3, show JSON response of list response.json
        exactly 2, whose "name" matches "Include", show JSON response of list response.json
        for each resource of whose "name" matches "Include", show JSON response of list response.json: the resource is deleted
        given second response as accept "application/json" using HTTP GET to Resources API
        exactly 1, show JSON response of second response.json
