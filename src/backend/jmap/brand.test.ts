import { describe, expect, it } from "vitest";
import { brandAddress, isSendingService } from "./brand";

const at = (name: string, email: string) => ({ name, email });

describe("brandAddress", () => {
  const shop = [at("Example® Shop", "call@example.com")];

  it("takes the shop's Reply-To for mail from a sending service", () => {
    expect(brandAddress(at("Example® Shop", "store+53334442142@g.shopifyemail.com"), shop)).toBe("call@example.com");
    expect(brandAddress(at("example®", "no-reply@sendcloud.com"), shop)).toBe("call@example.com");
    expect(brandAddress(at("EXAMPLE", "x@sendcloud.com"), [at("", "Help@Shop.Example.ORG")])).toBe(
      "help@shop.example.org",
    );
    expect(brandAddress(at("Example", "no-reply@mystore.wix.com"), shop)).toBe("call@example.com");
    expect(brandAddress(at("Example UK", "x@shopifyemail.com"), [at("", "hi@example.co.uk")])).toBe("hi@example.co.uk");
  });

  it("keeps the sender's own address otherwise", () => {
    expect(brandAddress(at("Cheap Deals", "x@sendcloud.com"), [at("", "help@example.net")])).toBeUndefined();
    expect(brandAddress(at("gmail fan", "x@sendcloud.com"), [at("", "me@gmail.com")])).toBeUndefined();
    expect(brandAddress(at("Sendcloud", "x@sendcloud.com"), [at("", "a@sendcloud.com")])).toBeUndefined();
    expect(brandAddress({ email: "x@sendcloud.com" }, shop)).toBeUndefined();
    // General mail services: anyone can pick name and Reply-To there.
    expect(brandAddress(at("Example", "x@sendgrid.net"), shop)).toBeUndefined();
    expect(brandAddress(at("Example", "x@mcsv.net"), shop)).toBeUndefined();
    expect(brandAddress(at("Example", "shop@example.net"), shop)).toBeUndefined();
  });
});

describe("isSendingService", () => {
  it("knows the services and nothing else", () => {
    expect(isSendingService("No-Reply@Sendcloud.com")).toBe(true);
    expect(isSendingService("store@g.shopifyemail.com")).toBe(true);
    expect(isSendingService("call@shop.example")).toBe(false);
  });
});
