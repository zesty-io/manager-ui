import Box from "@mui/material/Box";
import { Head } from "shell/components/Head";

export default function ItemHead(props) {
  return (
    <Box
      sx={{
        flex: 1,
        overflowX: "auto",
        bgcolor: "grey.50",
        height: "100%",
        pl: 4,
      }}
    >
      <Head resourceZUID={props.itemZUID} />
    </Box>
  );
}
