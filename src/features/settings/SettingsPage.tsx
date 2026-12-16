import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BrandLogo } from "@/components/layout/BrandLogo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getCompanySettings,
  updateCompanySettings,
  uploadAttachment,
} from "@/services/notificationService";

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { data: settings } = useQuery({
    queryKey: ["company-settings"],
    queryFn: getCompanySettings,
  });

  const [companyName, setCompanyName] = useState("ASM INTERIORS");
  const [appName, setAppName] = useState("ASM INTERIORS – Business Management System");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [gst, setGst] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setCompanyName(settings.company_name);
    setAppName(settings.app_name);
    setPhone(settings.phone || "");
    setEmail(settings.email || "");
    setAddress(settings.address || "");
    setGst(settings.gst_number || "");
    setLogoUrl(settings.logo_url);
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!settings?.id) throw new Error("Company settings row not initialized");
      return updateCompanySettings(settings.id, {
        company_name: companyName,
        app_name: appName,
        phone: phone || null,
        email: email || null,
        address: address || null,
        gst_number: gst || null,
        logo_url: logoUrl,
      });
    },
    onSuccess: () => {
      toast.success("Application settings saved.");
      queryClient.invalidateQueries({ queryKey: ["company-settings"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save settings"),
  });

  const handleLogoUpload = async (file?: File) => {
    if (!file) return;
    try {
      const url = await uploadAttachment(file, "branding");
      setLogoUrl(url);
      toast.success("Logo uploaded. Click Save Settings to apply.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Logo upload failed");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Application Settings</h1>
        <p className="text-xs text-muted-foreground">
          Configure ASM INTERIORS branding, company logo placement, and contact details.
        </p>
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Company Identity & Logo</CardTitle>
          <CardDescription>Displayed across dashboards and exported reports.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4">
            <BrandLogo logoUrl={logoUrl} />
            <div className="space-y-1">
              <Label>Upload Company Logo</Label>
              <Input
                type="file"
                accept="image/*"
                onChange={(e) => handleLogoUpload(e.target.files?.[0])}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Company Name</Label>
              <Input value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Application Title</Label>
              <Input value={appName} onChange={(e) => setAppName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Official Phone</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Official Email</Label>
              <Input value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>GST / Registration Number</Label>
              <Input value={gst} onChange={(e) => setGst(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Studio / Office Address</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
          </div>

          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? "Saving..." : "Save Settings"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
