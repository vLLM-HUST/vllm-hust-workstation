import { describe,expect,it } from "vitest";
import { inferenceUrl } from "./inferenceUrl";
describe("web inference destination",()=>{
  for(const path of ["/api/chat","/v1/completions","/api/advisory"] as const){
    it("binds "+path+" to 9460 only on the deployed hostname",()=>{
      expect(inferenceUrl(path,"https://ws.sage.org.ai")).toBe("https://api.gennova.sage.org.ai:32010/workstation"+path);
      for(const x of ["http://localhost:3000","https://other.example","https://ws.sage.org.ai.example"])
        expect(inferenceUrl(path,x)).toBe(path);
    });
  }
});
