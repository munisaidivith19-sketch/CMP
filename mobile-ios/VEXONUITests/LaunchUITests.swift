import XCTest

/// UI smoke tests. They launch with `-ui-testing` (in-memory secrets, so no
/// saved session) and never contact a real server or use real accounts.
final class LaunchUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor
    func testLaunchShowsSignIn() {
        let app = XCUIApplication()
        app.launchArguments = ["-ui-testing"]
        app.launch()
        XCTAssertTrue(app.textFields["login.email"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["login.submit"].exists)
    }

    @MainActor
    func testEmptySubmitShowsValidationWithoutNetwork() {
        let app = XCUIApplication()
        app.launchArguments = ["-ui-testing"]
        app.launch()
        let submit = app.buttons["login.submit"]
        XCTAssertTrue(submit.waitForExistence(timeout: 10))
        submit.tap()
        XCTAssertTrue(app.staticTexts["Email is required"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.staticTexts["Password is required"].exists)
    }

    /// The app talks only to the college server: there is no Server option on sign-in.
    @MainActor
    func testSignInHasNoServerOption() {
        let app = XCUIApplication()
        app.launchArguments = ["-ui-testing"]
        app.launch()
        XCTAssertTrue(app.buttons["login.submit"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["login.server"].exists)
        XCTAssertEqual(app.textFields["login.email"].placeholderValue, "you@jnn.edu.in")
    }

    /// The Hostel search bar keeps the keyboard and every typed letter.
    @MainActor
    func testHostelSearchKeepsTypedText() {
        let app = XCUIApplication()
        app.launchArguments = ["-ui-testing", "-ui-test-hostel"]
        app.launch()
        let field = app.textFields["hostel.search"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        // Type like a person: a pause after each letter lets the list reload in between.
        for letter in ["r", "a", "v", "i"] {
            field.typeText(letter)
            Thread.sleep(forTimeInterval: 1.2)
        }
        XCTAssertEqual(field.value as? String, "ravi")
        // Clear, then a roll number: digits must stay plain 0–9.
        app.buttons["Clear search"].tap()
        field.tap()
        for digit in ["1", "1", "0", "2"] {
            field.typeText(digit)
            Thread.sleep(forTimeInterval: 0.6)
        }
        XCTAssertEqual(field.value as? String, "1102")
        // Tapping the box's padding (not the text) must still give it the keyboard.
        app.buttons["Clear search"].tap()
        app.swipeDown()
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.5)).withOffset(CGVector(dx: -30, dy: 0)).tap()
        field.typeText("ab")
        XCTAssertEqual(field.value as? String, "ab")
    }
}
