import { describe, expect, it } from "vitest";
import { brandAddress } from "./brand";

const at = (name: string, email: string) => ({ name, email });

describe("brandAddress", () => {
  const shop = [at("Example® Shop", "call@example.com")];

  it("takes the shop's Reply-To for mail from a sending service", () => {
    expect(brandAddress(at("Example® Shop", "store+53334442142@g.shopifyemail.com"), shop)).toBe("call@example.com");
    expect(brandAddress(at("example®", "no-reply@sendcloud.com"), shop)).toBe("call@example.com");
    expect(brandAddress(at("EXAMPLE", "x@sendgrid.net"), [at("", "Help@Shop.Example.ORG")])).toBe(
      "help@shop.example.org",
    );
    expect(brandAddress(at("Example", "no-reply@mystore.wix.com"), shop)).toBe("call@example.com");
    expect(brandAddress(at("Example UK", "x@sendgrid.net"), [at("", "hi@example.co.uk")])).toBe("hi@example.co.uk");
  });

  it("keeps the sender's own address otherwise", () => {
    expect(brandAddress(at("Cheap Deals", "x@sendgrid.net"), [at("", "help@example.net")])).toBeUndefined();
    expect(brandAddress(at("gmail fan", "x@sendgrid.net"), [at("", "me@gmail.com")])).toBeUndefined();
    expect(brandAddress(at("Sendcloud", "x@sendcloud.com"), [at("", "a@sendcloud.com")])).toBeUndefined();
    expect(brandAddress({ email: "x@mcsv.net" }, shop)).toBeUndefined();
    expect(brandAddress(at("Example", "shop@example.net"), shop)).toBeUndefined();
  });
});
