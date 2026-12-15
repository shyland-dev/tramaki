/**
 * Metadados de um provedor SAML (IdP) de teste. O certificado é autoassinado e só serve aos
 * testes (a chave privada foi descartada): nenhum login real passa com ele.
 */
export const TEST_IDP_CERT =
  'MIIDFTCCAf2gAwIBAgIUWDvp3T7MX7Es3BCAkrDgkA4OdewwDQYJKoZIhvcNAQELBQAwGjEYMBYGA1UEAwwPaWRwLmV4YW1wbGUuY29tMB4XDTI2MTIxNTE0MDM1OVoXDTM2MTIxMjE0MDM1OVowGjEYMBYGA1UEAwwPaWRwLmV4YW1wbGUuY29tMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA3IZhTWwsTGAFDtX5Yr3crGe0lQJbD8FXljuVicz6bG4F7dk3PvGF2ko7Pjz2A0L6j+OII5VuEr8nYWRtAyfRJMaGublOv+pZXEvylnhuhz1t758pqBSwrVkwFOTfidAPjWiM69IPyXAjnpSDE49X/Ai2QCdx5Rh8k5LjRUm8eZhxDBkOYmKpKAV0OeE1vJQ0ImtIx2yfEoQPmQQ2fFPHBrJwLLCvVjJzkBODdVlxioKlppTlUY3OuFqLlUfzbFBPxqR4q/1RbrhmI3rNPPpWaMC4R6p9XAGSDiaLgMNUSjpiPeL+mHqDXDJeYNfW1GkcyE4lu2G9dSf8qSSvor4OOQIDAQABo1MwUTAdBgNVHQ4EFgQU5pSjDDLZnvyaXlUc+WNumVv8+c8wHwYDVR0jBBgwFoAU5pSjDDLZnvyaXlUc+WNumVv8+c8wDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEALHpXs/tcWoC4y5dUhYQaMvdoNV/vnZRUgbtbffx0Je9VQNSx4YetYXc/v43S6F1z8930lIDxMkObkpT2DmuGwRQRIeMwjTACKOnYzwkkEVXMEpuM+Rb6nRGFNN/xW4P4V32Dg6g8rEe5clKtuf2IuQ7bsDIoU0V0z0FVTlRLLw26G2+tRFapBF9Nra3bu4TsVSOlKrjWKVgDYwuPc4XAs7UvaL79rSk2c85H53/mGb1aICCWeD078DRSg/wzmQ0s55M7eyrMQOf315U4HBPKKFo2hNxKoL21jD4k3DeKwwI4GAAT1t26dpyOmvdv/OS1ITYQM0hy3DYQJMKdyh9Q3w==';

export const testIdpMetadata = (entityId = 'https://idp.example.com/saml') => `<?xml version="1.0"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${entityId}">
  <md:IDPSSODescriptor WantAuthnRequestsSigned="false" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing">
      <ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <ds:X509Data><ds:X509Certificate>${TEST_IDP_CERT}</ds:X509Certificate></ds:X509Data>
      </ds:KeyInfo>
    </md:KeyDescriptor>
    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://idp.example.com/saml/sso"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>`;
