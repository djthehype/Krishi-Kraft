# Legacy Java prototype (do not use)

> **This code is insecure and is kept only for history.** It is not deployed anywhere and must not be used or copied into a real project. The working application is in [`app/`](../../app/).

This is the first version of Krishi Kraft, built at a 2024 hackathon: Java servlets and JSP pages on MySQL.

## Known problems (all fixed in `app/`)

| Problem | Where | How `app/` handles it |
|---|---|---|
| **Passwords stored and compared in plain text**, and the password kept in the session | `Register.java`, `Login.java` | bcrypt hashes (cost 12); nothing secret in the session |
| **Hard-coded admin login** (`admin@gmail.com` / `admin`) | `Login.java` | admins cannot be self-registered; accounts are created by the operator |
| Database connected as `root` with the password written in the source | most `.java` and `.jsp` files | credentials come from environment variables |
| A Google Maps API key embedded in a page | `Homepg.jsp` | removed (the map now uses OpenStreetMap, which needs no key) |
| No real access control on the pages, no tests, no schema file | everywhere | role checks on every route, a schema file and an automated test suite |
| The "hotspot" map showed six hard-coded sample circles, one outside India | `Homepg.jsp` | real NASA FIRMS detections, or clearly labelled sample data |

## About the credentials that were here

The database password and the Google Maps key that were committed have been replaced with placeholders (`CHANGE_ME_DB_PASSWORD`, `YOUR_GOOGLE_MAPS_API_KEY`) in the current files, and the compiled `.class` files that also contained the password were removed. Git history keeps old versions, so those values must be treated as exposed and rotated; deleting a file does not remove it from history.

## Layout

`Hackaccino copy/` holds the Maven-style project: `src/main/java` (servlets), `src/main/webapp` (JSP pages, images, the MySQL driver JAR).
