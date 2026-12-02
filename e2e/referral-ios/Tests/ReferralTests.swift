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

    func panel(_ username: String) throws {
        app.launch()
        route("auth")
        let user = app.textFields["usernameInput"]
        XCTAssertTrue(user.waitForExistence(timeout: 30))
        user.tap()
        user.typeText(username + "\n")
        let password = app.secureTextFields["passwordInput"]
        password.tap()
        password.typeText("localtestonly\n")
        let leftLogin = NSPredicate(format: "exists == false")
        let loginCompleted = XCTNSPredicateExpectation(predicate: leftLogin, object: user)
        XCTAssertEqual(XCTWaiter.wait(for: [loginCompleted], timeout: 30), .completed)
        route("userProfile")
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
        try visible(field).tap()
        let code = try XCTUnwrap(ProcessInfo.processInfo.environment["REFERRAL_CODE"])
        field.typeText(code + "\n")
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
