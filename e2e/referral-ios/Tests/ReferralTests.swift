import XCTest

final class ReferralTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.tdfrecords.app")

    func route(_ path: String) {
        app.open(URL(string: "tdf://" + path)!)
    }

    func visible(_ item: XCUIElement) throws -> XCUIElement {
        for _ in 0..<16 {
            if item.exists && item.isHittable { return item }
            app.swipeUp()
        }
        throw NSError(domain: "ReferralUI", code: 1,
                      userInfo: [NSLocalizedDescriptionKey: "Missing control: " + item.description])
    }

    func enter(_ text: String, in field: XCUIElement, secure: Bool = false) throws {
        field.tap()
        var prefix = ""
        for character in text {
            prefix.append(character)
            field.typeText(String(character))
            let expected = prefix
            let received = NSPredicate { _, _ in
                guard let value = field.value as? String else { return false }
                return secure ? value.count == expected.count : value == expected
            }
            let wait = XCTNSPredicateExpectation(predicate: received, object: nil)
            guard XCTWaiter.wait(for: [wait], timeout: 5) == .completed else {
                throw NSError(domain: "ReferralUI", code: 2, userInfo: [
                    NSLocalizedDescriptionKey: "Field did not acknowledge character at position " + String(expected.count)
                ])
            }
        }
    }

    func panel(_ username: String) throws {
        continueAfterFailure = false
        app.launch()
        route("auth")
        let user = app.textFields["usernameInput"]
        XCTAssertTrue(user.waitForExistence(timeout: 30))
        try enter(username, in: user)
        let password = app.secureTextFields["passwordInput"]
        try enter("localtestonly", in: password, secure: true)
        XCTAssertEqual(user.value as? String, username)
        password.typeText("\n")
        let absent = NSPredicate(format: "exists == false")
        let loginCompleted = XCTNSPredicateExpectation(predicate: absent, object: user)
        XCTAssertEqual(XCTWaiter.wait(for: [loginCompleted], timeout: 30), .completed)
        route("userProfile")
        let passwordSheet = app.sheets["Save Password?"]
        if passwordSheet.waitForExistence(timeout: 8) {
            let decline = passwordSheet.buttons["Not Now"]
            for _ in 0..<5 {
                if !decline.exists || !decline.isHittable { break }
                decline.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                let gone = NSPredicate { _, _ in !decline.exists || !decline.isHittable }
                if XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: gone, object: nil)],
                                  timeout: 2) == .completed { break }
            }
        }
        try visible(app.buttons["Invitaciones de la comunidad"]).tap()
    }

    func testIssuer() throws {
        try panel("simfan3")
        try visible(app.buttons["Obtener mi código para invitar"]).tap()
        let code = app.staticTexts.matching(NSPredicate(format: "label MATCHES[c] %@", "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")).firstMatch
        XCTAssertTrue(code.waitForExistence(timeout: 15))
        XCTAssertNotNil(UUID(uuidString: code.label))
    }

    func testRecipient() throws {
        try panel("simfan4")
        let field = app.textFields["Código de quien te invitó"]
        _ = try visible(field)
        let code = try XCTUnwrap(ProcessInfo.processInfo.environment["REFERRAL_CODE"])
        try enter(code, in: field)
        field.typeText("\n")
        let consent = app.switches.firstMatch
        _ = try visible(consent)
        XCTAssertEqual(consent.value as? String, "0")
        let submit = app.buttons["Registrar referido"]
        XCTAssertFalse(submit.isEnabled)
        consent.tap()
        try visible(submit).tap()
        XCTAssertTrue(app.staticTexts["Registramos tu referido."].waitForExistence(timeout: 20))
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "Referral confirmed"
        shot.lifetime = .keepAlways
        add(shot)
    }
}
